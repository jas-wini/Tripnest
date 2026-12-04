import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { leaveTrip } from "@/server/trips";

export async function DELETE(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Leaving the trip is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to leave the trip.");
    const { tripId } = await params;
    const result = await leaveTrip(user.uid, tripId);
    if (result === "missing") return tripProblem(404, "NOT_FOUND", "Trip not found.");
    if (result === "forbidden") return tripProblem(403, "FORBIDDEN", "The organizer cannot leave this trip.");
    return new Response(null, { status: 204, headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Leaving the trip is temporarily unavailable. Try again.");
  }
}
