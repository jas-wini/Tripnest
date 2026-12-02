import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

let client: S3Client | undefined;

export function photoStorageAvailable() {
  return Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);
}

function storage() {
  if (!photoStorageAvailable()) throw new Error("Photo storage is not configured.");
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

function object(key: string) {
  return { Bucket: process.env.R2_BUCKET!, Key: key };
}

export function signPhotoUpload(key: string, contentType: string, size: number, expiresIn: number) {
  return getSignedUrl(storage(), new PutObjectCommand({
    ...object(key), ContentType: contentType, ContentLength: size,
  }), { expiresIn, signableHeaders: new Set(["content-type", "content-length"]) });
}

export function readPhotoObject(key: string) {
  return storage().send(new GetObjectCommand(object(key)), { abortSignal: AbortSignal.timeout(15_000) });
}

export function publishPhotoObject(key: string, contentType: string, body: Uint8Array) {
  return storage().send(new PutObjectCommand({
    ...object(key), ContentType: contentType, ContentLength: body.length, Body: body,
  }), { abortSignal: AbortSignal.timeout(20_000) });
}

export function deletePhotoObject(key: string) {
  return storage().send(new DeleteObjectCommand(object(key)), { abortSignal: AbortSignal.timeout(10_000) });
}
