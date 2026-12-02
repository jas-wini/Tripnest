import { timingSafeEqual } from "node:crypto";
import { photoError } from "@/server/photo-api";
import { cleanupPhotoObjects } from "@/server/photos";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("Authorization") ?? "");
  if (!secret || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return tripProblem(401, "AUTH_REQUIRED", "Authentication required.");
  }
  try {
    return Response.json({ data: await cleanupPhotoObjects() }, { headers: privateHeaders });
  } catch (error) {
    return photoError(error);
  }
}
