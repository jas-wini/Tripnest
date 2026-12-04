import "server-only";
import { Binary, ObjectId, type ClientSession, type Db, type Document } from "mongodb";
import sharp from "sharp";
import { maxPhotoBytes, photoTypes, type AlbumPhoto, type PhotoType } from "@/lib/photos";
import { getDatabase, getMongoClient } from "./database";
import { deletePhotoObject, publishPhotoObject, readPhotoObject, signPhotoUpload } from "./photo-storage";

const objectId = /^[0-9a-f]{24}$/i;
const uploadSeconds = 300;
const leaseMs = 60_000;
const cleanupDelay = 10 * 60_000;
type Photo = {
  _id: ObjectId; tripId: ObjectId; uploaderId: string; caption?: string;
  status: "pending" | "processing" | "ready" | "deleting" | "deleted";
  stagingKey: string; declaredContentType: PhotoType; declaredSize: number; uploadExpiresAt: Date;
  publishedKey?: string; verifiedContentType?: PhotoType; sizeBytes?: number; readyAt?: Date;
  thumbnail?: { publishedKey: string; bytes: Binary };
  finalizeAttemptId?: string; finalizeLeaseUntil?: Date; deletedAt?: Date; createdAt: Date; updatedAt: Date;
};
type Cleanup = { _id: string; photoId: ObjectId; dueAt: Date };

export class PhotoProblem extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function missing(): never {
  throw new PhotoProblem(404, "NOT_FOUND", "Trip or photo not found.");
}

function expired(): never {
  throw new PhotoProblem(410, "UPLOAD_EXPIRED", "The upload expired. Start a new upload for this photo.");
}

function id(value: string) {
  if (!objectId.test(value)) missing();
  return new ObjectId(value);
}

async function member(db: Db, tripId: ObjectId, uid: string, session?: ClientSession) {
  const result = await db.collection<{ role: "traveler" | "organizer" }>("memberships")
    .findOne({ tripId, userId: uid, status: "active" }, { session, projection: { role: 1 } });
  if (!result) missing();
  return result;
}

async function lockMember(db: Db, tripId: ObjectId, uid: string, session: ClientSession) {
  const result = await db.collection<{ role: "traveler" | "organizer" }>("memberships")
    .findOneAndUpdate({ tripId, userId: uid, status: "active" }, { $inc: { writeRevision: 1 } }, { session, projection: { role: 1 } });
  if (!result) missing();
  return result;
}

function dto(photo: Photo, uid: string, role: string, uploader?: string): AlbumPhoto {
  return {
    id: photo._id.toHexString(), caption: photo.caption, uploader: uploader || "Tripnest traveler",
    createdAt: photo.createdAt.toISOString(), contentUrl: `/api/trips/${photo.tripId}/photos/${photo._id}/content`,
    canDelete: photo.uploaderId === uid || role === "organizer",
  };
}

let indexes: Promise<unknown> | undefined;
function ensureIndexes(db: Db) {
  indexes ??= Promise.all([
    db.collection("photos").createIndex({ stagingKey: 1 }, { unique: true }),
    db.collection("photos").createIndex({ publishedKey: 1 }, { unique: true, partialFilterExpression: { publishedKey: { $exists: true } } }),
    db.collection("photos").createIndex({ tripId: 1, status: 1, readyAt: -1, _id: -1 }),
    db.collection("photos").createIndex({ status: 1, uploadExpiresAt: 1 }),
    db.collection("photoCleanup").createIndex({ dueAt: 1 }),
  ]).catch(error => { indexes = undefined; throw error; });
  return indexes;
}

export async function listPhotos(uid: string, trip: string, limit: number, cursor?: string) {
  const tripId = id(trip);
  const db = await getDatabase();
  const actor = await member(db, tripId, uid);
  const after: Document = {};
  if (cursor !== undefined) {
    const match = /^([0-9a-f]{24})\.(\d{13})\.([0-9a-f]{24})$/.exec(cursor);
    if (!match || match[1] !== tripId.toHexString()) throw new PhotoProblem(400, "INVALID_CURSOR", "Invalid photo cursor.");
    const readyAt = new Date(Number(match[2]));
    after.$or = [{ readyAt: { $lt: readyAt } }, { readyAt, _id: { $lt: new ObjectId(match[3]) } }];
  }
  const rows = await db.collection<Photo>("photos").aggregate<Photo & { uploader?: string }>([
    { $match: { tripId, status: "ready", ...after } },
    { $sort: { readyAt: -1, _id: -1 } }, { $limit: limit + 1 },
    { $project: { thumbnail: 0 } },
    { $lookup: { from: "users", localField: "uploaderId", foreignField: "_id", as: "profile", pipeline: [{ $project: { displayName: 1 } }] } },
    { $set: { uploader: { $first: "$profile.displayName" } } },
  ]).toArray();
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(row => dto(row, uid, actor.role, row.uploader)),
    nextCursor: rows.length > limit && last?.readyAt ? `${tripId}.${last.readyAt.getTime()}.${last._id}` : null,
  };
}

export async function initializePhoto(uid: string, trip: string, contentType: PhotoType, sizeBytes: number, caption?: string) {
  const tripId = id(trip);
  const db = await getDatabase();
  const client = await getMongoClient();
  await member(db, tripId, uid);
  await ensureIndexes(db);
  const now = new Date();
  const _id = new ObjectId();
  const stagingKey = `staging/${tripId}/${_id}`;
  const uploadExpiresAt = new Date(now.getTime() + uploadSeconds * 1000);
  // Signing is local. Return the URL only after its staging and cleanup records commit.
  const uploadUrl = await signPhotoUpload(stagingKey, contentType, sizeBytes, uploadSeconds);
  await client.withSession(session => session.withTransaction(async () => {
    await lockMember(db, tripId, uid, session);
    await db.collection<Photo>("photos").insertOne({
      _id, tripId, uploaderId: uid, caption, status: "pending", stagingKey,
      declaredContentType: contentType, declaredSize: sizeBytes, uploadExpiresAt, createdAt: now, updatedAt: now,
    }, { session });
    await db.collection<Cleanup>("photoCleanup").insertOne({
      _id: stagingKey, photoId: _id, dueAt: new Date(uploadExpiresAt.getTime() + cleanupDelay),
    }, { session });
  }));
  return {
    photoId: _id.toHexString(), uploadUrl, method: "PUT", requiredHeaders: { "Content-Type": contentType }, expiresAt: uploadExpiresAt.toISOString(),
  };
}

async function verifyBytes(bytes: Uint8Array, contentType: PhotoType) {
  try {
    const image = sharp(bytes, { limitInputPixels: 25_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    const formats: Record<PhotoType, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
    if (metadata.format !== formats[contentType] || (metadata.pages ?? 1) !== 1) throw new Error("Image format mismatch.");
    await image.stats();
  } catch {
    throw new PhotoProblem(415, "UNSUPPORTED_IMAGE", "Use a valid JPEG, PNG or WebP photo up to 25 megapixels.");
  }
}

export async function finalizePhoto(uid: string, trip: string, photo: string) {
  const tripId = id(trip), _id = id(photo);
  const db = await getDatabase(), client = await getMongoClient();
  const photos = db.collection<Photo>("photos");
  const cleanup = db.collection<Cleanup>("photoCleanup");
  const selector = { _id, tripId, uploaderId: uid };
  const attempt = new ObjectId().toHexString();
  const key = `photos/${tripId}/${_id}/${attempt}`;
  const claim = await client.withSession(session => session.withTransaction(async () => {
    const actor = await member(db, tripId, uid, session);
    const current = await photos.findOne(selector, { session });
    if (!current || current.status === "deleted" || current.status === "deleting") missing();
    if (current.status === "ready") return { ready: dto(current, uid, actor.role) } as const;
    const now = new Date();
    if (current.status === "processing" && current.finalizeLeaseUntil && current.finalizeLeaseUntil > now) return null;
    if (current.uploadExpiresAt <= now) expired();
    await photos.updateOne(selector, { $set: {
      status: "processing", finalizeAttemptId: attempt, finalizeLeaseUntil: new Date(now.getTime() + leaseMs), updatedAt: now,
    } }, { session });
    await cleanup.insertOne({ _id: key, photoId: _id, dueAt: new Date(now.getTime() + cleanupDelay) }, { session });
    return { current } as const;
  }));
  if (!claim) return null;
  if ("ready" in claim) return claim.ready;
  const { current } = claim;
  const owned = { ...selector, status: "processing" as const, finalizeAttemptId: attempt };
  try {
    const object = await readPhotoObject(current.stagingKey).catch(error => {
      if (error?.$metadata?.httpStatusCode === 404) throw new PhotoProblem(409, "UPLOAD_MISSING", "Upload the photo before publishing.");
      throw error;
    });
    if (!object.Body || object.ContentLength !== current.declaredSize || object.ContentLength > maxPhotoBytes) {
      object.Body && "destroy" in object.Body && object.Body.destroy();
      throw new PhotoProblem(422, "INVALID_PHOTO_SIZE", "The uploaded file size did not match.");
    }
    const bytes = await object.Body.transformToByteArray();
    if (bytes.length !== current.declaredSize) throw new PhotoProblem(422, "INVALID_PHOTO_SIZE", "The uploaded file size did not match.");
    await verifyBytes(bytes, current.declaredContentType);
    await publishPhotoObject(key, current.declaredContentType, bytes);

    return await client.withSession(session => session.withTransaction(async () => {
      const actor = await lockMember(db, tripId, uid, session);
      const now = new Date();
      const published = await photos.findOneAndUpdate({ ...owned, finalizeLeaseUntil: { $gt: now } }, {
        $set: {
          status: "ready", publishedKey: key, verifiedContentType: current.declaredContentType,
          sizeBytes: bytes.length, readyAt: now, updatedAt: now,
        },
        $unset: { finalizeAttemptId: "", finalizeLeaseUntil: "" },
      }, { session, returnDocument: "after" });
      if (!published) throw new PhotoProblem(409, "FINALIZE_RETRY", "Publishing did not finish. Retry this photo.");
      await cleanup.deleteOne({ _id: key }, { session });
      const profile = await db.collection<{ _id: string; displayName?: string }>("users").findOne({ _id: uid }, { session });
      return dto(published, uid, actor.role, profile?.displayName);
    }));
  } catch (error) {
    await photos.updateOne(owned, {
      $set: { status: "pending", updatedAt: new Date() }, $unset: { finalizeAttemptId: "", finalizeLeaseUntil: "" },
    });
    throw error;
  }
}

export async function getPhotoContent(uid: string, trip: string, photo: string, thumbnail = false) {
  const tripId = id(trip), _id = id(photo);
  const db = await getDatabase();
  await member(db, tripId, uid);
  const photos = db.collection<Photo>("photos");
  const selector = { _id, tripId, status: "ready" as const };
  const row = await photos.findOne(selector, {
    projection: { publishedKey: 1, verifiedContentType: 1, ...(thumbnail ? { thumbnail: 1 } : {}) },
  });
  if (!row?.publishedKey || !row.verifiedContentType || !photoTypes.includes(row.verifiedContentType)) missing();
  const { publishedKey } = row;
  if (thumbnail && row.thumbnail?.publishedKey === publishedKey) {
    return { type: "image/webp", body: Uint8Array.from(row.thumbnail.bytes.value()) };
  }

  const object = await readPhotoObject(publishedKey);
  if (!object.Body) missing();
  if (thumbnail) {
    const bytes = await object.Body.transformToByteArray();
    const image = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate()
      .resize(360, 360, { fit: "cover", withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
    const saved = await photos.updateOne({ ...selector, publishedKey }, {
      $set: { thumbnail: { publishedKey, bytes: new Binary(image) } },
    });
    if (!saved.matchedCount) missing();
    return { type: "image/webp", body: Uint8Array.from(image) };
  }
  return { type: row.verifiedContentType, body: object.Body.transformToWebStream() };
}

export async function removePhoto(uid: string, trip: string, photo: string) {
  const tripId = id(trip), _id = id(photo);
  const db = await getDatabase(), client = await getMongoClient();
  await client.withSession(session => session.withTransaction(async () => {
    const actor = await lockMember(db, tripId, uid, session);
    const photos = db.collection<Photo>("photos");
    const row = await photos.findOne({ _id, tripId, status: { $in: ["ready", "deleting", "deleted"] } }, { session });
    if (!row) missing();
    if (row.uploaderId !== uid && actor.role !== "organizer") throw new PhotoProblem(403, "FORBIDDEN", "Only the uploader or organizer can delete this photo.");
    if (row.status === "ready") await queuePhotoDeletion(db, session, { tripId, _id }, new Date());
  }));
}

export async function queuePhotoDeletion(db: Db, session: ClientSession, scope: { tripId: ObjectId; _id?: ObjectId }, now: Date) {
  const photos = db.collection<Photo>("photos");
  const filter = { ...scope, status: "ready" as const };
  const rows = await photos.find<Pick<Photo, "_id" | "publishedKey">>(filter, {
    session, projection: { _id: 1, publishedKey: 1 },
  }).toArray();
  if (!rows.length) return;

  await photos.updateMany(filter, {
    $set: { status: "deleting", deletedAt: now, updatedAt: now }, $unset: { thumbnail: "" },
  }, { session });
  const jobs = rows.flatMap(({ _id, publishedKey }) => publishedKey ? [{ _id: publishedKey, photoId: _id, dueAt: now }] : []);
  if (jobs.length) await db.collection<Cleanup>("photoCleanup").insertMany(jobs, { session });
}

export async function cleanupPhotoObjects() {
  const db = await getDatabase();
  const queue = db.collection<Cleanup>("photoCleanup");
  const photos = db.collection<Photo>("photos");
  const now = new Date();
  const jobs = await queue.find({ dueAt: { $lte: now } }).sort({ dueAt: 1 }).limit(10).toArray();
  const results = await Promise.all(jobs.map(async job => {
    try {
      await deletePhotoObject(job._id);
      await photos.updateOne({ _id: job.photoId, status: "deleting", publishedKey: job._id }, {
        $set: { status: "deleted", updatedAt: now }, $unset: { publishedKey: "" },
      });
      await photos.updateOne({
        _id: job.photoId, stagingKey: job._id, status: { $in: ["pending", "processing"] },
        uploadExpiresAt: { $lte: now },
      }, { $set: { status: "deleted", updatedAt: now }, $unset: { finalizeAttemptId: "", finalizeLeaseUntil: "" } });
      await queue.deleteOne({ _id: job._id });
      return true;
    } catch {
      await queue.updateOne({ _id: job._id }, { $set: { dueAt: new Date(Date.now() + cleanupDelay) } });
      return false;
    }
  }));
  const cleaned = results.filter(Boolean).length;
  return { cleaned, remaining: jobs.length - cleaned };
}
