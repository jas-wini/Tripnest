import "server-only";
import { createHash } from "node:crypto";
import { Binary, type ClientSession, type Db, type ObjectId } from "mongodb";
import sharp from "sharp";
import { maxTripCoverBytes, tripCovers, type BuiltInTripCover, type TripCover } from "@/lib/trip-cover";

export class InvalidTripCover extends Error {}

type CoverImage = { _id: ObjectId; image: Binary };
export type PreparedTripCover = { cover: TripCover | null; fingerprint: string | null; image?: Buffer };

export async function prepareTripCover(value: unknown): Promise<PreparedTripCover> {
  if (value === null || value === undefined) return { cover: null, fingerprint: null };
  if (typeof value === "string" && Object.hasOwn(tripCovers, value)) {
    return { cover: value as BuiltInTripCover, fingerprint: value };
  }
  const invalid = () => new InvalidTripCover("Choose a JPEG, PNG, or WebP image up to 2 MB.");
  const image = typeof value === "object" && value && "image" in value ? value.image : undefined;
  if (typeof image !== "string" || image.length > Math.ceil(maxTripCoverBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) throw invalid();
  const bytes = Buffer.from(image, "base64");
  if (!bytes.length || bytes.length > maxTripCoverBytes) throw invalid();
  try {
    const source = sharp(bytes, { limitInputPixels: 25_000_000, failOn: "warning" });
    const { format } = await source.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp") throw invalid();
    const optimized = await source.rotate().resize(1200, 900, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return { cover: "upload", fingerprint: createHash("sha256").update(bytes).digest("hex"), image: optimized };
  } catch {
    throw invalid();
  }
}

export async function writeTripCover(db: Db, session: ClientSession, _id: ObjectId, image?: Buffer) {
  const covers = db.collection<CoverImage>("tripCovers");
  if (image) {
    await covers.updateOne({ _id }, { $set: { image: new Binary(image) } }, { upsert: true, session });
  } else {
    await covers.deleteOne({ _id }, { session });
  }
}

export async function readTripCover(db: Db, _id: ObjectId, session: ClientSession) {
  const row = await db.collection<CoverImage>("tripCovers").findOne({ _id }, { session });
  return row?.image.value();
}
