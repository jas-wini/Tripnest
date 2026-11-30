import "server-only";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { MongoServerError, ObjectId, type Filter } from "mongodb";
import { normalizeTripInput, type TripInput } from "@/lib/trip-input";
import { getDatabase, getMongoClient } from "./database";

type Trip = TripInput & {
  _id: ObjectId;
  planningRevision: number;
  createdAt: Date;
  updatedAt: Date;
  creation?: { userId: string; key: string; keys?: string[]; input: TripInput };
};

export class TripSubmissionConflict extends Error {}
type Role = "organizer" | "traveler";
type Membership = {
  _id: ObjectId;
  tripId: ObjectId;
  userId: string;
  role: Role;
  status: "active" | "left";
  joinedAt: Date;
  writeRevision: number;
};

const limits = { name: 100, destination: 150, startDate: 10, endDate: 10, currency: 3 };
const currencies = new Set(Intl.supportedValuesOf("currency"));

function isDate(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateTrip(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).some((field) => !Object.hasOwn(limits, field))) return null;
  const input = normalizeTripInput(raw);
  const fields: Partial<Record<keyof TripInput, string>> = {};

  for (const key of Object.keys(limits) as (keyof TripInput)[]) {
    if (!input[key] || input[key].length > limits[key]) {
      fields[key] = "Enter a valid value.";
    }
  }

  if (!isDate(input.startDate)) fields.startDate = "Enter a valid start date.";
  if (!isDate(input.endDate)) fields.endDate = "Enter a valid end date.";
  if (!fields.startDate && !fields.endDate && input.endDate < input.startDate) {
    fields.endDate = "End date must be on or after the start date.";
  }

  if (!currencies.has(input.currency)) fields.currency = "Choose a supported currency.";
  return { input, fields };
}

function summarize(trip: TripInput & { _id: ObjectId }, role: Role) {
  const { _id, name, destination, startDate, endDate, currency } = trip;
  return { id: _id.toHexString(), name, destination, startDate, endDate, currency, role };
}

function initialInvite(tripId: ObjectId, userId: string, createdAt: Date) {
  const key = Buffer.from(process.env.TRIPNEST_INVITE_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("TRIPNEST_INVITE_KEY must be a base64-encoded 32-byte key.");
  const token = randomBytes(32).toString("base64url");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(tripId.toHexString()));
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    tripId,
    tokenDigest: createHash("sha256").update(token).digest("hex"),
    encryptedToken: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url"),
    status: "active",
    createdBy: userId,
    createdAt,
    writeRevision: 0,
  };
}

let indexes: Promise<unknown> | undefined;

export async function createTrip(
  user: { uid: string; name?: string; email?: string },
  input: TripInput,
  submissionKey: string,
  pendingKeys: string[] = [],
) {
  const db = await getDatabase();
  const trips = db.collection<Trip>("trips");
  const submission = {
    "creation.userId": user.uid,
    $or: [{ "creation.key": submissionKey }, { "creation.keys": submissionKey }],
  };

  async function originalResult() {
    const original = await trips.findOne(submission);
    if (!original?.creation) return null;
    const saved = original.creation.input;
    if ((Object.keys(limits) as (keyof TripInput)[]).some((field) => saved[field] !== input[field])) {
      throw new TripSubmissionConflict();
    }
    return { summary: summarize({ ...saved, _id: original._id }, "organizer"), key: original.creation.key };
  }

  const original = await originalResult();
  if (original) return original;

  indexes ??= Promise.all([
    trips.createIndex({ "creation.userId": 1, "creation.keys": 1 }, {
      unique: true,
      partialFilterExpression: { "creation.keys": { $exists: true } },
    }),
    trips.createIndex({ "creation.userId": 1, "creation.key": 1 }, {
      unique: true,
      partialFilterExpression: { "creation.key": { $exists: true } },
    }),
    db.collection("memberships").createIndexes([
      { key: { tripId: 1, userId: 1 }, unique: true },
      { key: { tripId: 1 }, unique: true, partialFilterExpression: { role: "organizer" } },
      { key: { userId: 1, status: 1, joinedAt: -1, _id: -1 } },
    ]),
    db.collection("invites").createIndexes([
      { key: { tokenDigest: 1 }, unique: true },
      { key: { tripId: 1 }, unique: true, partialFilterExpression: { status: "active" } },
    ]),
  ]).catch((error: unknown) => {
    indexes = undefined;
    throw error;
  });
  await indexes;

  try {
    if (pendingKeys.length) {
      // Old browser fingerprints are opaque, so match their stored keys against committed trips.
      const legacy = await trips.findOne({
        "creation.userId": user.uid,
        "creation.key": { $in: pendingKeys },
        "creation.input.timeZone": { $exists: true },
        "creation.input.name": input.name,
        "creation.input.destination": input.destination,
        "creation.input.startDate": input.startDate,
        "creation.input.endDate": input.endDate,
        "creation.input.currency": input.currency,
      }, { sort: { createdAt: -1, _id: -1 } });
      if (legacy?.creation) {
        const claim = await trips.updateOne(
          { _id: legacy._id, "creation.userId": user.uid, "creation.key": legacy.creation.key },
          { $addToSet: { "creation.keys": submissionKey } },
          { writeConcern: { w: "majority" } },
        );
        if (!claim.matchedCount) throw new Error("The recovered trip no longer exists.");
        return {
          summary: summarize({ ...legacy.creation.input, _id: legacy._id }, "organizer"),
          key: legacy.creation.key,
        };
      }
    }

    const now = new Date();
    const trip: Trip = {
      ...input, _id: new ObjectId(), planningRevision: 0, createdAt: now, updatedAt: now,
      creation: { userId: user.uid, key: submissionKey, keys: [submissionKey], input },
    };
    const invite = initialInvite(trip._id, user.uid, now);
    const client = await getMongoClient();

    await client.withSession((session) => session.withTransaction(async () => {
      await trips.insertOne(trip, { session });
      await db.collection<{ _id: string }>("users").updateOne(
        { _id: user.uid },
        { $setOnInsert: { displayName: user.name || user.email?.split("@")[0] || "Tripnest traveler", createdAt: now, updatedAt: now } },
        { upsert: true, session },
      );
      await db.collection<Membership>("memberships").insertOne({
        _id: new ObjectId(), tripId: trip._id, userId: user.uid, role: "organizer",
        status: "active", joinedAt: now, writeRevision: 0,
      }, { session });
      await db.collection("invites").insertOne(invite, { session });
    }, { writeConcern: { w: "majority" } }));
    return { summary: summarize(trip, "organizer"), key: submissionKey };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const committed = await originalResult();
      if (committed) return committed;
    }
    throw error;
  }
}

export function tripCursor(value: string) {
  if (!/^[0-9a-f]{46}$/i.test(value)) return null;
  const joinedAt = new Date(Number.parseInt(value.slice(0, 22), 16));
  if (Number.isNaN(joinedAt.getTime())) return null;
  return { joinedAt, _id: new ObjectId(value.slice(22)) };
}

const tripMembershipJoin = [
  { $lookup: { from: "trips", localField: "tripId", foreignField: "_id", as: "trip" } },
  { $unwind: "$trip" },
];

export async function featuredTrip(uid: string, today: string) {
  const db = await getDatabase();
  const [row] = await db.collection<Membership>("memberships").aggregate<Membership & { trip: Trip }>([
    { $match: { userId: uid, status: "active" } },
    ...tripMembershipJoin,
    { $match: { "trip.endDate": { $gte: today } } },
    { $sort: { "trip.startDate": 1, "trip.endDate": 1, _id: 1 } },
    { $limit: 1 },
  ]).toArray();
  return row ? summarize(row.trip, row.role) : null;
}

export async function listTrips(
  uid: string,
  limit = 20,
  cursor?: NonNullable<ReturnType<typeof tripCursor>>,
  excludeTripId?: string,
) {
  const db = await getDatabase();
  const match: Filter<Membership> = { userId: uid, status: "active" };
  if (excludeTripId) match.tripId = { $ne: new ObjectId(excludeTripId) };
  if (cursor) {
    match.$or = [
      { joinedAt: { $lt: cursor.joinedAt } },
      { joinedAt: cursor.joinedAt, _id: { $lt: cursor._id } },
    ];
  }
  const rows = await db.collection<Membership>("memberships").aggregate<Membership & { trip: Trip }>([
    { $match: match },
    { $sort: { joinedAt: -1, _id: -1 } },
    ...tripMembershipJoin,
    { $limit: limit + 1 },
  ]).toArray();
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ trip, role }) => summarize(trip, role)),
    nextCursor: rows.length > limit && last
      ? last.joinedAt.getTime().toString(16).padStart(22, "0") + last._id.toHexString()
      : null,
  };
}
