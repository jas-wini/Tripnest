import "server-only";
import { Long, ObjectId, type ClientSession, type Db, type Document } from "mongodb";
import type { Idea } from "@/lib/ideas";
import { maxMinorAmount } from "@/lib/money";
import { getDatabase, getMongoClient } from "./database";

export const ideaIdPattern = /^[0-9a-f]{24}$/i;

type IdeaRecord = {
  _id: ObjectId;
  tripId: ObjectId;
  authorId: string;
  title: string;
  location?: string;
  notes?: string;
  bookingUrl?: string;
  estimatedCostMinor?: Long;
  createdAt: Date;
  submissionKey?: string;
};
type Vote = { tripId: ObjectId; ideaId: ObjectId; voterId: string; createdAt: Date };

export class IdeaProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const fields = { title: 120, location: 160, notes: 2000, bookingUrl: 2048, estimatedCostMinor: 19 };
type Input = Partial<Pick<IdeaRecord, "title" | "location" | "notes" | "bookingUrl">> & { estimatedCostMinor?: string };

export function validateIdea(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const entries = Object.entries(payload);
  if (entries.some(([key]) => !Object.hasOwn(fields, key))) return null;
  const input: Input = {};
  for (const [key, value] of entries as [keyof Input, unknown][]) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > fields[key]) return null;
    input[key] = value.trim();
  }
  if (!input.title) return null;
  if (input.estimatedCostMinor !== undefined &&
    (!/^\d+$/.test(input.estimatedCostMinor) || BigInt(input.estimatedCostMinor) > maxMinorAmount)) return null;
  if (input.estimatedCostMinor !== undefined) input.estimatedCostMinor = BigInt(input.estimatedCostMinor).toString();
  if (input.bookingUrl) {
    try {
      const link = new URL(input.bookingUrl);
      if (!["https:", "http:"].includes(link.protocol) || link.username || link.password) return null;
      input.bookingUrl = link.href;
    } catch {
      return null;
    }
  }
  return { ...input, title: input.title };
}

function serialize(row: IdeaRecord, voteCount = 0, votedByMe = false): Idea {
  const { _id, title, authorId, location, notes, bookingUrl, estimatedCostMinor, createdAt } = row;
  return {
    id: _id.toHexString(), title, authorId, location, notes, bookingUrl,
    estimatedCostMinor: estimatedCostMinor?.toString(), createdAt: createdAt.toISOString(), voteCount, votedByMe,
  };
}

let ideaIndex: Promise<string[]> | undefined;
let voteIndex: Promise<string[]> | undefined;

async function writeAsActiveMember<T>(
  db: Db, tripId: ObjectId, uid: string, write: (session: ClientSession) => Promise<T>,
) {
  const client = await getMongoClient();
  return client.withSession(session => session.withTransaction(async () => {
    // Departure updates this same row, so a transaction that loses the race
    // retries against the current membership before making any changes.
    const member = await db.collection("memberships").updateOne(
      { tripId, userId: uid, status: "active" }, { $inc: { writeRevision: 1 } }, { session },
    );
    if (!member.matchedCount) throw new IdeaProblem(404, "NOT_FOUND", "Trip not found.");
    return write(session);
  }, { writeConcern: { w: "majority" } }));
}

export async function createIdea(
  uid: string,
  tripId: string,
  input: NonNullable<ReturnType<typeof validateIdea>>,
  submissionKey: string,
) {
  const db = await getDatabase();
  const ideas = db.collection<IdeaRecord>("ideas");
  ideaIndex ??= ideas.createIndexes([
    { key: { tripId: 1, createdAt: -1, _id: -1 } },
    { key: { tripId: 1, authorId: 1, submissionKey: 1 }, unique: true, partialFilterExpression: { submissionKey: { $exists: true } } },
  ]).catch(error => {
    ideaIndex = undefined;
    throw error;
  });
  await ideaIndex;
  const selector = { tripId: new ObjectId(tripId), authorId: uid, submissionKey };
  const { estimatedCostMinor, ...text } = input;
  const row: IdeaRecord = {
    _id: new ObjectId(), ...selector, createdAt: new Date(), ...text,
    ...(estimatedCostMinor !== undefined ? { estimatedCostMinor: Long.fromString(estimatedCostMinor) } : {}),
  };
  return writeAsActiveMember(db, selector.tripId, uid, async session => {
    const original = await ideas.findOne(selector, { session, promoteLongs: false });
    if (!original) {
      await ideas.insertOne(row, { session });
      return serialize(row);
    }
    const result = serialize(original);
    if ((Object.keys(fields) as (keyof Input)[]).some(field => result[field] !== input[field])) {
      throw new IdeaProblem(409, "IDEMPOTENCY_CONFLICT", "That submission key was already used for different idea details.");
    }
    return result;
  });
}

export async function listIdeas(tripId: string, uid: string, limit = 20, cursor?: string) {
  const trip = new ObjectId(tripId);
  const pageFilter: Document = {};
  if (cursor !== undefined) {
    const [scope, viewer, timestamp, id, ...extra] = cursor.split(".");
    const date = new Date(Number(timestamp));
    if (extra.length || scope !== tripId || viewer !== Buffer.from(uid).toString("base64url") ||
      !/^\d{13}$/.test(timestamp ?? "") || Number.isNaN(date.getTime()) || !ideaIdPattern.test(id ?? "")) {
      throw new IdeaProblem(400, "INVALID_CURSOR", "The Ideas cursor is invalid.");
    }
    pageFilter.$or = [{ createdAt: { $lt: date } }, { createdAt: date, _id: { $lt: new ObjectId(id) } }];
  }
  const db = await getDatabase();
  const [result] = await db.collection<IdeaRecord>("ideas").aggregate<{
    page: (IdeaRecord & { tally: { count: number; mine: boolean }[]; author: { displayName: string }[]; schedule: { _id: ObjectId; date: string }[] })[];
    total: { count: number }[];
  }>([
    { $match: { tripId: trip } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $facet: {
      total: [{ $count: "count" }],
      page: [
        { $match: pageFilter }, { $limit: limit + 1 },
        { $lookup: {
          from: "votes", localField: "_id", foreignField: "ideaId", as: "tally",
          pipeline: [{ $match: { tripId: trip } }, { $group: { _id: null, count: { $sum: 1 }, mine: { $max: { $eq: ["$voterId", { $literal: uid }] } } } }],
        } },
        { $lookup: { from: "users", localField: "authorId", foreignField: "_id", as: "author", pipeline: [{ $project: { displayName: 1 } }] } },
        { $lookup: {
          from: "itineraryItems", localField: "_id", foreignField: "sourceIdeaId", as: "schedule",
          pipeline: [{ $match: { tripId: trip } }, { $sort: { date: 1, _id: 1 } }, { $limit: 1 }, { $project: { date: 1 } }],
        } },
      ],
    } },
  ], { promoteLongs: false }).toArray();
  const page = result.page.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(row => ({
      ...serialize(row, Number(row.tally[0]?.count ?? 0), row.tally[0]?.mine ?? false),
      authorName: row.author[0]?.displayName,
      scheduled: row.schedule[0] ? { id: row.schedule[0]._id.toHexString(), date: row.schedule[0].date } : undefined,
    })),
    total: Number(result.total[0]?.count ?? 0),
    nextCursor: result.page.length > limit && last
      ? [tripId, Buffer.from(uid).toString("base64url"), String(last.createdAt.getTime()), last._id.toHexString()].join(".")
      : null,
  };
}

export async function setIdeaVote(uid: string, tripId: string, ideaId: string, voted: boolean) {
  if (!ideaIdPattern.test(ideaId)) throw new IdeaProblem(404, "NOT_FOUND", "Idea not found.");
  const db = await getDatabase();
  const trip = new ObjectId(tripId);
  const idea = new ObjectId(ideaId);
  const votes = db.collection<Vote>("votes");
  voteIndex ??= votes.createIndexes([
    { key: { ideaId: 1, voterId: 1 }, unique: true },
    { key: { tripId: 1, ideaId: 1 } },
  ]).catch(error => {
    voteIndex = undefined;
    throw error;
  });
  await voteIndex;
  const selector = { tripId: trip, ideaId: idea, voterId: uid };
  return writeAsActiveMember(db, trip, uid, async session => {
    if (!(await db.collection<IdeaRecord>("ideas").findOne({ _id: idea, tripId: trip }, { session }))) {
      throw new IdeaProblem(404, "NOT_FOUND", "Idea not found.");
    }
    if (voted) {
      await votes.updateOne(selector, { $setOnInsert: { createdAt: new Date() } }, { upsert: true, session });
    } else {
      await votes.deleteOne(selector, { session });
    }
    const [tally] = await votes.aggregate<{ count: number; mine: boolean }>([
      { $match: { tripId: trip, ideaId: idea } },
      { $group: { _id: null, count: { $sum: 1 }, mine: { $max: { $eq: ["$voterId", { $literal: uid }] } } } },
    ], { session }).toArray();
    return { ideaId, voteCount: tally?.count ?? 0, votedByMe: tally?.mine ?? false };
  });
}
