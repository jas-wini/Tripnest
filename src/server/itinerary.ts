import "server-only";
import { ObjectId, type Filter } from "mongodb";
import type { ItineraryItem } from "@/lib/itinerary";
import { isCalendarDate, tripCalendar } from "@/lib/trip-calendar";
import { getDatabase, getMongoClient } from "./database";

type Row = Omit<ItineraryItem, "id" | "sourceIdeaId"> & {
  _id: ObjectId;
  tripId: ObjectId;
  sourceIdeaId?: ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
type Changes = { title?: string; date?: string; time?: string | null; location?: string | null; notes?: string | null; sourceIdeaId?: string };
type ActivityCreation = { _id: string; tripId: ObjectId; result: ReturnType<typeof serialize>; request?: Changes };

const fields = { title: 120, date: 10, time: 5, location: 160, notes: 2000, sourceIdeaId: 24 };
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const idPattern = /^[0-9a-f]{24}$/i;
const order = { date: 1, time: 1, _id: 1 } as const;

export class ItineraryProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new ItineraryProblem(422, "VALIDATION_FAILED", message);
}

function serialize(row: Row) {
  const { _id, title, date, time, location, notes, sourceIdeaId } = row;
  return {
    id: _id.toHexString(), title, date,
    ...(time !== undefined ? { time } : {}),
    ...(location !== undefined ? { location } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(sourceIdeaId ? { sourceIdeaId: sourceIdeaId.toHexString() } : {}),
  };
}

export function parseItineraryChanges(payload: unknown, create: boolean): Changes {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) invalid("Enter itinerary item details.");
  const input = payload as Record<string, unknown>;
  const keys = Object.keys(input);
  if (!keys.length || keys.some((key) => !Object.hasOwn(fields, key) || (!create && key === "sourceIdeaId"))) invalid("Enter supported itinerary fields.");
  const changes: Changes = {};

  for (const key of keys as (keyof Changes)[]) {
    const value = input[key];
    const required = key === "title" || key === "date" || key === "sourceIdeaId";
    if (!required && value === null && (!create || typeof input.sourceIdeaId === "string")) {
      changes[key as "time" | "location" | "notes"] = null;
      continue;
    }
    if (typeof value !== "string" || !value.trim() || value.trim().length > fields[key]) invalid(`Enter a valid ${key}.`);
    const normalized = value.trim();
    if (key === "date" && !isCalendarDate(normalized)) invalid("Enter a valid calendar date.");
    if (key === "time" && !timePattern.test(normalized)) invalid("Enter a time in HH:mm format.");
    if (key === "sourceIdeaId" && !idPattern.test(normalized)) invalid("Choose a valid source idea.");
    changes[key] = key === "sourceIdeaId" ? normalized.toLowerCase() : normalized;
  }
  if (create && (!changes.date || (!changes.title && !changes.sourceIdeaId))) invalid("Enter a date and title or choose an idea.");
  return changes;
}

export async function listItinerary(tripId: string, { from, to, limit = 20, cursor }: {
  from?: string; to?: string; limit?: number; cursor?: string;
}) {
  const filter: Filter<Row> = { tripId: new ObjectId(tripId) };
  if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to)) || (from && to && from > to)) {
    throw new ItineraryProblem(400, "INVALID_REQUEST", "Enter a valid date range.");
  }
  if (from || to) filter.date = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  if (cursor) {
    const [scope, start, end, date, time, id, ...extra] = cursor.split(".");
    if (extra.length || scope !== tripId || start !== (from ?? "") || end !== (to ?? "") ||
      !isCalendarDate(date ?? "") || !idPattern.test(id ?? "") || (time && !timePattern.test(time))) {
      throw new ItineraryProblem(400, "INVALID_CURSOR", "The itinerary cursor is invalid.");
    }
    const itemId = new ObjectId(id);
    filter.$or = time ? [
      { date: { $gt: date } },
      { date, time: { $gt: time } },
      { date, time, _id: { $gt: itemId } },
    ] : [
      { date: { $gt: date } },
      { date, time: { $exists: true } },
      { date, time: { $exists: false }, _id: { $gt: itemId } },
    ];
  }
  const db = await getDatabase();
  const rows = await db.collection<Row>("itineraryItems").find(filter).sort(order).limit(limit + 1).toArray();
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(serialize),
    nextCursor: rows.length > limit && last
      ? [tripId, from ?? "", to ?? "", last.date, last.time ?? "", last._id.toHexString()].join(".")
      : null,
  };
}

export async function nextItineraryActivity(tripId: string) {
  const now = tripCalendar();
  const db = await getDatabase();
  const item = await db.collection<Row>("itineraryItems").findOne({
    tripId: new ObjectId(tripId),
    $or: [
      { date: { $gt: now.date } },
      { date: now.date, time: { $exists: false } },
      { date: now.date, time: { $gte: now.time } },
    ],
  }, { sort: order });
  return item ? serialize(item) : null;
}

let itineraryIndex: Promise<string> | undefined;
let activityCreationIndex: Promise<string> | undefined;

export async function writeItinerary(uid: string, tripId: string, operation:
  { kind: "create"; changes: Changes; submissionKey: string } |
  { kind: "edit"; itemId: string; changes: Changes } |
  { kind: "delete"; itemId: string }
) {
  if (!idPattern.test(tripId) || ("itemId" in operation && !idPattern.test(operation.itemId))) {
    throw new ItineraryProblem(404, "NOT_FOUND", "Itinerary item not found.");
  }

  const db = await getDatabase();
  const client = await getMongoClient();
  const tripObjectId = new ObjectId(tripId);
  const items = db.collection<Row>("itineraryItems");
  itineraryIndex ??= items.createIndex({ tripId: 1, ...order }).catch((error: unknown) => {
    itineraryIndex = undefined;
    throw error;
  });
  await itineraryIndex;
  const creations = db.collection<ActivityCreation>("itineraryCreations");
  if (operation.kind === "create") {
    activityCreationIndex ??= creations.createIndex({ tripId: 1 }).catch((error: unknown) => {
      activityCreationIndex = undefined;
      throw error;
    });
    await activityCreationIndex;
  }

  return client.withSession((session) => session.withTransaction(async () => {
    const membership = await db.collection("memberships").findOne({ tripId: tripObjectId, userId: uid, status: "active" }, { session });
    if (!membership) throw new ItineraryProblem(404, "NOT_FOUND", "Trip not found.");
    if (membership.role !== "organizer") throw new ItineraryProblem(403, "FORBIDDEN", "Only the organizer can change the itinerary.");

    // Future trip date edits use the same trip document to serialize against these writes.
    const trip = await db.collection("trips").findOneAndUpdate(
      { _id: tripObjectId }, { $inc: { planningRevision: 1 } }, { session, returnDocument: "after" },
    );
    if (!trip) throw new ItineraryProblem(404, "NOT_FOUND", "Trip not found.");

    const creationId = operation.kind === "create"
      ? JSON.stringify([tripObjectId.toHexString(), uid, operation.submissionKey])
      : null;
    if (operation.kind === "create" && creationId) {
      const original = await creations.findOne({ _id: creationId }, { session });
      if (original) {
        const changes = operation.changes;
        if ((Object.keys(fields) as (keyof Changes)[]).some(field => (original.request ?? original.result)[field] !== changes[field])) {
          throw new ItineraryProblem(409, "IDEMPOTENCY_CONFLICT", "That submission key was already used for different activity details.");
        }
        return original.result;
      }
    }

    const date = operation.kind !== "delete" ? operation.changes.date : undefined;
    if (date && (date < trip.startDate || date > trip.endDate)) invalid("The activity date must fall within the trip dates.");

    if (operation.kind === "create") {
      if (!creationId) throw new Error("Missing activity submission key.");
      const { title, date: itemDate, time, location, notes, sourceIdeaId } = operation.changes;
      const ideaId = sourceIdeaId ? new ObjectId(sourceIdeaId) : undefined;
      const idea = ideaId ? await db.collection<{ _id: ObjectId; title: string; location?: string; notes?: string }>("ideas")
        .findOne({ _id: ideaId, tripId: tripObjectId }, { session }) : null;
      if (ideaId && !idea) throw new ItineraryProblem(404, "NOT_FOUND", "Idea not found.");
      if (ideaId && await items.findOne({ tripId: tripObjectId, sourceIdeaId: ideaId }, { session })) {
        throw new ItineraryProblem(409, "IDEA_ALREADY_SCHEDULED", "This idea is already scheduled. Open the itinerary to change it.");
      }
      const finalTitle = title ?? idea?.title;
      const finalLocation = location === undefined ? idea?.location : location;
      const finalNotes = notes === undefined ? idea?.notes : notes;
      if (!finalTitle || !itemDate) invalid("Enter a title and date.");
      const now = new Date();
      const row: Row = {
        _id: new ObjectId(), tripId: tripObjectId, title: finalTitle, date: itemDate, createdAt: now, updatedAt: now,
        ...(time ? { time } : {}), ...(finalLocation ? { location: finalLocation } : {}),
        ...(finalNotes ? { notes: finalNotes } : {}), ...(ideaId ? { sourceIdeaId: ideaId } : {}),
      };
      await items.insertOne(row, { session });
      const result = serialize(row);
      await creations.insertOne({ _id: creationId, tripId: tripObjectId, result, request: operation.changes }, { session });
      return result;
    }

    const selector = { _id: new ObjectId(operation.itemId), tripId: tripObjectId };
    if (operation.kind === "delete") {
      const result = await items.deleteOne(selector, { session });
      if (!result.deletedCount) throw new ItineraryProblem(404, "NOT_FOUND", "Itinerary item not found.");
      for (const name of ["tasks", "personalExpenses", "groupExpenses"]) {
        await db.collection(name).updateMany({ tripId: tripObjectId, itineraryItemId: selector._id }, { $unset: { itineraryItemId: "" } }, { session });
      }
      return null;
    }

    const set = Object.fromEntries(Object.entries(operation.changes).filter(([, value]) => value !== null));
    const unset = Object.fromEntries(Object.entries(operation.changes).filter(([, value]) => value === null).map(([key]) => [key, "" as const]));
    const updated = await items.findOneAndUpdate(selector, {
      $set: { ...set, updatedAt: new Date() },
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
    }, { session, returnDocument: "after" });
    if (!updated) throw new ItineraryProblem(404, "NOT_FOUND", "Itinerary item not found.");
    return serialize(updated);
  }, { writeConcern: { w: "majority" } }));
}
