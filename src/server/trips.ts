import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { MongoServerError, ObjectId, type ClientSession, type Db, type Filter } from "mongodb";
import { isCalendarDate } from "@/lib/trip-calendar";
import { normalizeTripInput, type TripInput } from "@/lib/trip-input";
import { getDatabase, getMongoClient } from "./database";
import type { TripCover } from "@/lib/trip-cover";
import { prepareTripCover, readTripCover, writeTripCover, type PreparedTripCover } from "./trip-cover";
import { queuePhotoDeletion } from "./photos";

type Trip = TripInput & {
  _id: ObjectId;
  planningRevision: number;
  createdAt: Date;
  updatedAt: Date;
  cover?: TripCover | null;
  archivedAt?: Date;
  deletedAt?: Date;
  creation?: { userId: string; key: string; keys?: string[]; input: TripInput; cover?: TripCover | null; coverFingerprint?: string | null };
};

export class TripSubmissionConflict extends Error {}
type Role = "organizer" | "traveler";
type Membership = {
  _id: ObjectId;
  tripId: ObjectId;
  userId: string;
  role: Role;
  status: "active" | "left" | "archived";
  joinedAt: Date;
  writeRevision: number;
  leftAt?: Date;
};

const limits = { name: 100, destination: 150, startDate: 10, endDate: 10, currency: 3 };
const currencies = new Set(Intl.supportedValuesOf("currency"));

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

  if (!isCalendarDate(input.startDate)) fields.startDate = "Enter a valid start date.";
  if (!isCalendarDate(input.endDate)) fields.endDate = "Enter a valid end date.";
  if (!fields.startDate && !fields.endDate && input.endDate < input.startDate) {
    fields.endDate = "End date must be on or after the start date.";
  }

  if (!currencies.has(input.currency)) fields.currency = "Choose a supported currency.";
  return { input, fields };
}

function summarize(trip: TripInput & { _id: ObjectId; cover?: TripCover | null }, role: Role) {
  const { _id, name, destination, startDate, endDate, currency } = trip;
  return { id: _id.toHexString(), name, destination, startDate, endDate, currency, role, ...(trip.cover ? { cover: trip.cover } : {}) };
}

function inviteEncryptionKey() {
  const key = Buffer.from(process.env.TRIPNEST_INVITE_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("TRIPNEST_INVITE_KEY must be a base64-encoded 32-byte key.");
  return key;
}

function initialInvite(tripId: ObjectId, userId: string, createdAt: Date) {
  const token = randomBytes(32).toString("base64url");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", inviteEncryptionKey(), iv);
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

type TripUser = { uid: string; name?: string; email?: string };

async function ensureTripUser(db: Db, user: TripUser, now: Date, session: ClientSession) {
  await db.collection<{ _id: string }>("users").updateOne(
    { _id: user.uid },
    { $setOnInsert: { displayName: user.name || user.email?.split("@")[0] || "Tripnest traveler", createdAt: now, updatedAt: now } },
    { upsert: true, session },
  );
}

let indexes: Promise<unknown> | undefined;

export async function createTrip(
  user: TripUser,
  input: TripInput,
  submissionKey: string,
  pendingKeys: string[] = [],
  cover?: PreparedTripCover,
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
    if ((original.creation.coverFingerprint ?? null) !== (cover?.fingerprint ?? null) || (Object.keys(limits) as (keyof TripInput)[]).some((field) => saved[field] !== input[field])) {
      throw new TripSubmissionConflict();
    }
    return { summary: summarize({ ...saved, _id: original._id, cover: original.creation.cover }, "organizer"), key: original.creation.key };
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
    if (pendingKeys.length && !cover?.cover) {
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
      cover: cover?.cover,
      creation: { userId: user.uid, key: submissionKey, keys: [submissionKey], input, cover: cover?.cover, coverFingerprint: cover?.fingerprint },
    };
    const invite = initialInvite(trip._id, user.uid, now);
    const client = await getMongoClient();

    await client.withSession((session) => session.withTransaction(async () => {
      await trips.insertOne(trip, { session });
      if (cover?.image) await writeTripCover(db, session, trip._id, cover.image);
      await ensureTripUser(db, user, now, session);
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


export async function getTripForMember(uid: string, id: string) {
  if (!/^[0-9a-f]{24}$/i.test(id)) return null;

  const db = await getDatabase();
  const [row] = await db.collection<Membership>("memberships").aggregate<Membership & { trip: Trip }>([
    { $match: { tripId: new ObjectId(id), userId: uid, status: "active" } },
    ...tripMembershipJoin,
    { $limit: 1 },
  ]).toArray();
  return row ? summarize(row.trip, row.role) : null;
}

type Invite = {
  tripId: ObjectId;
  tokenDigest: string;
  encryptedToken?: string;
  status: "active" | "revoked";
  createdAt: Date;
  revokedAt?: Date;
  writeRevision: number;
};

function decryptInvite(tripId: ObjectId, encryptedToken: string) {
  const encoded = Buffer.from(encryptedToken, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", inviteEncryptionKey(), encoded.subarray(0, 12));
  decipher.setAAD(Buffer.from(tripId.toHexString()));
  decipher.setAuthTag(encoded.subarray(12, 28));
  return Buffer.concat([decipher.update(encoded.subarray(28)), decipher.final()]).toString("utf8");

}

export async function getActiveInvite(uid: string, id: string) {
  const trip = await getTripForMember(uid, id);
  if (!trip) return { access: "missing" } as const;
  if (trip.role !== "organizer") return { access: "forbidden" } as const;

  const db = await getDatabase();
  const invite = await db.collection<Invite>("invites").findOne({ tripId: new ObjectId(id), status: "active" });
  if (!invite) return { access: "allowed", invite: null } as const;

  const token = invite.encryptedToken ? decryptInvite(invite.tripId, invite.encryptedToken) : null;
  return { access: "allowed", invite: { token, createdAt: invite.createdAt, version: invite._id.toHexString() } } as const;
}

export async function manageInvite(uid: string, id: string, action: "rotate" | "revoke", expectedVersion: string | null) {
  if (!/^[0-9a-f]{24}$/i.test(id)) return { access: "missing" } as const;
  const tripId = new ObjectId(id);
  const db = await getDatabase();
  const client = await getMongoClient();
  return client.withSession(session => session.withTransaction(async () => {
    const membership = await db.collection<Membership>("memberships").findOne(
      { tripId, userId: uid, status: "active" }, { session },
    );
    if (!membership || !(await db.collection<Trip>("trips").findOne({ _id: tripId }, { session }))) {
      return { access: "missing" } as const;
    }
    if (membership.role !== "organizer") return { access: "forbidden" } as const;

    const invites = db.collection<Invite>("invites");
    const active = await invites.findOne({ tripId, status: "active" }, { session, projection: { _id: 1 } });
    if ((active?._id.toHexString() ?? null) !== expectedVersion) return { access: "conflict" } as const;
    // Serialize link management, including when no active invite exists.
    await db.collection<Membership>("memberships").updateOne(
      { _id: membership._id }, { $inc: { writeRevision: 1 } }, { session },
    );
    const now = new Date();
    // Redemption writes this same invite before granting membership.
    if (active) await invites.updateOne({ _id: active._id, status: "active" }, {
      $set: { status: "revoked", revokedAt: now },
      $unset: { encryptedToken: "" },
      $inc: { writeRevision: 1 },
    }, { session });

    if (action === "revoke") return { access: "allowed", invite: null } as const;
    const next = initialInvite(tripId, uid, now);
    const { insertedId } = await invites.insertOne({ ...next, status: "active" }, { session });
    return { access: "allowed", invite: {
      token: decryptInvite(tripId, next.encryptedToken), createdAt: now, version: insertedId.toHexString(),
    } } as const;
  }, { writeConcern: { w: "majority" } }));
}

export class InviteRateLimit extends Error {
  constructor(public retryAfter: number) {
    super("Too many invite attempts.");
  }
}

export async function redeemInvite(user: TripUser, token: string, now = new Date()) {
  const db = await getDatabase();
  const client = await getMongoClient();
  const windowMs = 10 * 60 * 1000;
  const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
  const attempts = await db.collection<{ _id: string; windowStart: number; count: number }>("inviteRedemptionLimits").findOneAndUpdate(
    { _id: user.uid },
    [{ $set: {
      windowStart,
      count: { $cond: [
        { $eq: ["$windowStart", windowStart] },
        { $min: [21, { $add: ["$count", 1] }] },
        1,
      ] },
    } }],
    { upsert: true, returnDocument: "after" },
  );
  if (attempts && attempts.count > 20) {
    throw new InviteRateLimit(Math.ceil((windowStart + windowMs - now.getTime()) / 1000));
  }

  const tokenDigest = createHash("sha256").update(token).digest("hex");
  return client.withSession((session) => session.withTransaction(async () => {
    const invite = await db.collection<Invite>("invites").findOneAndUpdate(
      { tokenDigest, status: "active" },
      { $inc: { writeRevision: 1 } },
      { session },
    );
    if (!invite) return null;

    const trip = await db.collection<Trip>("trips").findOne({ _id: invite.tripId, archivedAt: { $exists: false }, deletedAt: { $exists: false } }, { session });
    if (!trip) return null;
    const memberships = db.collection<Membership>("memberships");
    const selector = { tripId: trip._id, userId: user.uid };
    const membership = await memberships.findOne(selector, { session });
    if (membership?.status === "active") return summarize(trip, membership.role);

    await ensureTripUser(db, user, now, session);
    if (membership) {
      await memberships.updateOne(
        { _id: membership._id },
        { $set: { status: "active", joinedAt: now }, $unset: { leftAt: "" }, $inc: { writeRevision: 1 } },
        { session },
      );
    } else {
      await memberships.insertOne({
        _id: new ObjectId(), ...selector, role: "traveler", status: "active", joinedAt: now, writeRevision: 0,
      }, { session });
    }
    return summarize(trip, membership?.role ?? "traveler");
  }, { writeConcern: { w: "majority" } }));
}

export async function invitePreview(token: string) {
  const db = await getDatabase();
  const tokenDigest = createHash("sha256").update(token).digest("hex");
  const [preview] = await db.collection<Invite>("invites").aggregate<{
    tripId: string;
    name: string;
    destination: string;
    startDate: string;
    endDate: string;
    organizer?: string;
    memberCount: number;
  }>([
    { $match: { tokenDigest, status: "active" } },
    { $limit: 1 },
    ...tripMembershipJoin,
    { $lookup: { from: "users", localField: "createdBy", foreignField: "_id", as: "organizer" } },
    { $lookup: {
      from: "memberships", localField: "tripId", foreignField: "tripId", as: "members",
      pipeline: [{ $match: { status: "active" } }, { $count: "count" }],
    } },
    { $project: {
      _id: 0,
      tripId: { $toString: "$tripId" },
      name: "$trip.name", destination: "$trip.destination",
      startDate: "$trip.startDate", endDate: "$trip.endDate",
      organizer: { $first: "$organizer.displayName" },
      memberCount: { $ifNull: [{ $first: "$members.count" }, 0] },
    } },
  ]).toArray();
  return preview ?? null;
}

export async function leaveTrip(uid: string, id: string) {
  if (!/^[0-9a-f]{24}$/i.test(id)) return "missing";
  const tripId = new ObjectId(id);
  const client = await getMongoClient();
  const db = await getDatabase();
  const memberships = db.collection<Membership>("memberships");
  return client.withSession(session => session.withTransaction(async () => {
    const member = await memberships.findOne({ tripId, userId: uid }, { session });
    if (!member || member.status === "archived") return "missing";
    if (member.role !== "traveler") return "forbidden";
    if (member.status === "left") return "left";

    const now = new Date();
    // Task assignments write the same membership revision before updating tasks.
    await memberships.updateOne({ _id: member._id }, {
      $set: { status: "left", leftAt: now }, $inc: { writeRevision: 1 },
    }, { session });
    await db.collection("tasks").updateMany({ tripId, assigneeId: uid, status: "todo" }, {
      $unset: { assigneeId: "" }, $set: { updatedAt: now },
    }, { session });
    return "left";
  }, { writeConcern: { w: "majority" } }));
}


export async function tripMembers(uid: string, tripId: string, page?: { limit: number; after?: string }) {
  if (!/^[0-9a-f]{24}$/i.test(tripId)) return [];
  const db = await getDatabase();
  return db.collection<Membership>("memberships").aggregate<{
    userId: string;
    role: Role;
    joinedAt: Date;
    displayName?: string;
  }>([
    { $match: { tripId: new ObjectId(tripId), userId: uid, status: "active" } },
    { $limit: 1 },
    { $lookup: {
      from: "memberships", localField: "tripId", foreignField: "tripId", as: "members",
      pipeline: [
        { $match: { status: "active", ...(page?.after ? { userId: { $gt: page.after } } : {}) } },
        { $sort: page ? { userId: 1 } : { role: 1, joinedAt: 1, _id: 1 } },
        ...(page ? [{ $limit: page.limit + 1 }] : []),
        { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "profile" } },
        { $project: { _id: 0, userId: 1, role: 1, joinedAt: 1, displayName: { $first: "$profile.displayName" } } },
      ],
    } },
    { $unwind: "$members" },
    { $replaceWith: "$members" },
  ]).toArray();
}


type InviteContinuation = {
  _id: string;
  tokenDigest: string;
  recipientDigest: string;
  expiresAt: Date;
};
type InviteResendCooldown = { _id: string; nextAllowedAt: Date };

function continuationRecipientDigest(email: string) {
  return createHmac("sha256", inviteEncryptionKey())
    .update("tripnest-invite-recipient:")
    .update(email.trim().toLowerCase())
    .digest("hex");
}

let nativeContinuationLimitIndex: Promise<string> | undefined;
let continuationIndex: Promise<string> | undefined;
let inviteResendCooldownIndex: Promise<string> | undefined;

async function storeInviteContinuation(db: Db, details: Omit<InviteContinuation, "_id" | "expiresAt">, now: Date) {
  const reference = randomBytes(32).toString("base64url");
  await db.collection<InviteContinuation>("inviteContinuations").insertOne({
    ...details,
    _id: createHash("sha256").update(reference).digest("hex"),
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
  });
  return reference;
}

async function reserveNativeContinuation(db: Db, tokenDigest: string, now: Date) {
  const windowMs = 10 * 60 * 1000;
  const limit = 20;
  const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
  const expiresAt = new Date(windowStart + windowMs);
  const attempts = db.collection<{ _id: string; count: number; expiresAt: Date }>("nativeInviteContinuationLimits");
  nativeContinuationLimitIndex ??= attempts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((error: unknown) => {
    nativeContinuationLimitIndex = undefined;
    throw error;
  });
  await nativeContinuationLimitIndex;

  const result = await attempts.findOneAndUpdate(
    { _id: `${tokenDigest}:${windowStart}` },
    [{ $set: { expiresAt, count: { $min: [limit + 1, { $add: [{ $ifNull: ["$count", 0] }, 1] }] } } }],
    { upsert: true, returnDocument: "after" },
  );
  if (!result || result.count > limit) {
    throw new InviteRateLimit(Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)));
  }
}

export async function createInviteContinuation(token: string, email: string, options?: { native?: boolean }) {
  const db = await getDatabase();
  const tokenDigest = createHash("sha256").update(token).digest("hex");
  const invite = await db.collection<Invite>("invites").findOne({ tokenDigest, status: "active" });
  if (!invite?.encryptedToken) return null;

  if (options?.native) await reserveNativeContinuation(db, tokenDigest, new Date());

  const references = db.collection<InviteContinuation>("inviteContinuations");
  continuationIndex ??= references.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((error: unknown) => {
    continuationIndex = undefined;
    throw error;
  });
  await continuationIndex;

  return storeInviteContinuation(db, {
    tokenDigest,
    recipientDigest: continuationRecipientDigest(email),
  }, new Date());
}

async function activeInviteContinuation(reference: string) {
  const db = await getDatabase();
  const pending = await db.collection<InviteContinuation>("inviteContinuations").findOne({
    _id: createHash("sha256").update(reference).digest("hex"),
    expiresAt: { $gt: new Date() },
  });
  if (!pending?.recipientDigest) return null;
  const invite = await db.collection<Invite>("invites").findOne({ tokenDigest: pending.tokenDigest, status: "active" });
  if (!invite?.encryptedToken) return null;
  return { pending, tripId: invite.tripId, encryptedToken: invite.encryptedToken };
}

export async function refreshInviteContinuationForResend(reference: string, email: string) {
  const continuation = await activeInviteContinuation(reference);
  if (!continuation || continuation.pending.recipientDigest !== continuationRecipientDigest(email)) return null;

  const pending = continuation.pending;
  const db = await getDatabase();
  const cooldowns = db.collection<InviteResendCooldown>("inviteResendCooldowns");
  inviteResendCooldownIndex ??= cooldowns.createIndex({ nextAllowedAt: 1 }, { expireAfterSeconds: 0 }).catch((error: unknown) => {
    inviteResendCooldownIndex = undefined;
    throw error;
  });
  await inviteResendCooldownIndex;

  const now = new Date();
  if (pending.expiresAt <= now) return null;
  const cooldownId = `${pending.tokenDigest}:${pending.recipientDigest}`;
  try {
    // A live cooldown fails the filter, so the upsert collides with the existing ID.
    await cooldowns.updateOne(
      { _id: cooldownId, nextAllowedAt: { $lte: now } },
      { $set: { nextAllowedAt: new Date(now.getTime() + 30_000) } },
      { upsert: true },
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return null;
    throw error;
  }

  return storeInviteContinuation(db, {
    tokenDigest: pending.tokenDigest,
    recipientDigest: pending.recipientDigest,
  }, now);
}

export async function resolveInviteContinuation(reference: string, user: { email?: string; email_verified?: boolean }) {
  const continuation = await activeInviteContinuation(reference);
  if (!continuation) return { status: "unavailable" } as const;
  const { pending, tripId, encryptedToken } = continuation;
  if (!user.email || user.email_verified !== true || pending.recipientDigest !== continuationRecipientDigest(user.email)) {
    return { status: "wrong-account" } as const;
  }
  return { status: "ready", token: decryptInvite(tripId, encryptedToken) } as const;
}

export class TripEditProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function editTrip(uid: string, id: string, value: unknown) {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw new TripEditProblem(404, "NOT_FOUND", "Trip not found.");
  if (typeof value !== "object" || !value || Array.isArray(value)) {
    throw new TripEditProblem(422, "VALIDATION_FAILED", "Enter valid trip details.");
  }
  const { cover: coverInput, ...details } = value as Record<string, unknown>;
  const hasCover = Object.hasOwn(value, "cover");
  const entries = Object.entries(details);
  if ((!entries.length && !hasCover) || entries.some(([key, field]) => !["name", "destination", "startDate", "endDate"].includes(key) || typeof field !== "string")) {
    throw new TripEditProblem(422, "VALIDATION_FAILED", "Edit the trip name, destination, or travel dates.");
  }
  const db = await getDatabase();
  const client = await getMongoClient();
  const tripId = new ObjectId(id);
  const trips = db.collection<Trip>("trips");

  return client.withSession(session => session.withTransaction(async () => {
    const member = await db.collection<Membership>("memberships").findOne({ tripId, userId: uid, status: "active" }, { session });
    if (!member) throw new TripEditProblem(404, "NOT_FOUND", "Trip not found.");
    if (member.role !== "organizer") throw new TripEditProblem(403, "FORBIDDEN", "Only the organizer can edit this trip.");

    // Itinerary writes take the same lock before validating their activity dates.
    const trip = await trips.findOneAndUpdate({ _id: tripId }, { $inc: { planningRevision: 1 } }, { session, returnDocument: "after" });
    if (!trip) throw new TripEditProblem(404, "NOT_FOUND", "Trip not found.");
    const cover = hasCover ? await prepareTripCover(coverInput) : undefined;
    const changes = Object.fromEntries(entries.map(([key, field]) => [key, (field as string).trim()]));
    const updated = { ...summarize(trip, member.role), ...changes };
    const { name, destination, startDate, endDate, currency } = updated;
    const validated = validateTrip({ name, destination, startDate, endDate, currency })!;
    const fieldError = Object.values(validated.fields)[0];
    if (fieldError) throw new TripEditProblem(422, "VALIDATION_FAILED", fieldError);

    if ((startDate !== trip.startDate || endDate !== trip.endDate) && await db.collection("itineraryItems").findOne({
      tripId, $or: [{ date: { $lt: startDate } }, { date: { $gt: endDate } }],
    }, { session, projection: { _id: 1 } })) {
      throw new TripEditProblem(409, "ACTIVITIES_OUTSIDE_TRIP", "The new dates would leave scheduled activities outside the trip. Move or remove those activities in the itinerary before saving.");
    }
    const saved = { ...trip, ...changes, ...(cover ? { cover: cover.cover } : {}) };
    await trips.updateOne({ _id: tripId }, { $set: { ...changes, ...(cover ? { cover: cover.cover } : {}), updatedAt: new Date() } }, { session });
    if (cover) await writeTripCover(db, session, tripId, cover.image);
    return summarize(saved, member.role);
  }, { writeConcern: { w: "majority" } }));
}

export async function closeTrip(uid: string, id: string, action: "archive" | "delete") {
  const notFound = () => new TripEditProblem(404, "NOT_FOUND", "Trip not found.");
  if (!/^[0-9a-f]{24}$/i.test(id)) throw notFound();
  const tripId = new ObjectId(id);
  const client = await getMongoClient();
  const db = await getDatabase();
  const trips = db.collection<Trip>("trips");
  const memberships = db.collection<Membership>("memberships");

  await client.withSession(session => session.withTransaction(async () => {
    const member = await memberships.findOne({ tripId, userId: uid, status: { $in: ["active", "archived"] } }, { session });
    if (!member) throw notFound();
    if (member.role !== "organizer") throw new TripEditProblem(403, "FORBIDDEN", "Only the organizer can close this trip.");

    const trip = await trips.findOne({ _id: tripId }, { session });
    if (!trip) throw notFound();
    if (trip.deletedAt || trip.archivedAt) {
      if ((trip.deletedAt && action === "delete") || (trip.archivedAt && action === "archive")) return;
      throw new TripEditProblem(409, "TRIP_ALREADY_CLOSED", "This trip has already been closed.");
    }

    const now = new Date();
    await trips.updateOne({ _id: tripId }, {
      $set: { updatedAt: now, ...(action === "archive" ? { archivedAt: now } : { deletedAt: now }) },
      $inc: { planningRevision: 1 },
    }, { session });
    // Redemption writes the invite. Expense and planning mutations write membership or trip revisions.
    await db.collection<Invite>("invites").updateOne({ tripId, status: "active" }, {
      $set: { status: "revoked", revokedAt: now },
      $unset: { encryptedToken: "" },
      $inc: { writeRevision: 1 },
    }, { session });
    await memberships.updateMany({ tripId, status: "active" }, {
      $set: { status: "archived" }, $inc: { writeRevision: 1 },
    }, { session });

    if (action === "delete") {
      const options = { session, projection: { _id: 1 } };
      if (await memberships.findOne({ tripId, userId: { $ne: uid } }, options)
        || await db.collection("personalExpenses").findOne({ tripId }, options)
        || await db.collection("groupExpenses").findOne({ tripId }, options)) {
        throw new TripEditProblem(409, "TRIP_DELETE_UNAVAILABLE", "Only trips no one else has joined and with no expenses can be deleted. You can archive this trip.");
      }
      await queuePhotoDeletion(db, session, { tripId }, now);
      await writeTripCover(db, session, tripId);
    }
  }, { writeConcern: { w: "majority" } }));
}

export async function getTripCover(uid: string, id: string) {
  if (!/^[0-9a-f]{24}$/i.test(id)) return undefined;
  const tripId = new ObjectId(id);
  const db = await getDatabase();
  const client = await getMongoClient();
  return client.withSession({ snapshot: true }, async session => {
    const membership = await db.collection<Membership>("memberships").findOne(
      { userId: uid, tripId, status: "active" }, { session, projection: { _id: 1 } },
    );
    return membership ? readTripCover(db, tripId, session) : undefined;
  });
}
