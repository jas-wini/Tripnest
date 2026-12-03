import { getTripApiUser } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getTripCover } from "@/server/trips";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view this cover.");
    const image = await getTripCover(user.uid, (await params).tripId);
    if (!image) return tripProblem(404, "NOT_FOUND", "Trip cover not found.");
    return new Response(Uint8Array.from(image), {
      headers: { ...privateHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "This trip cover is temporarily unavailable.");
  }
}
