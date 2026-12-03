import "server-only";
import { NextResponse } from "next/server";
import { tripSubmissionKeyPattern } from "@/lib/trip-input";
import { getTripApiUser, nativeIdToken } from "./auth";
import { ItineraryProblem, parseItineraryChanges, writeItinerary } from "./itinerary";
import { privateHeaders, tripProblem } from "./trip-api";

export function itineraryError(error: unknown) {
  if (error instanceof ItineraryProblem) return tripProblem(error.status, error.code, error.message);
  return tripProblem(503, "SERVICE_UNAVAILABLE", "The itinerary is temporarily unavailable.");
}

export async function changeItinerary(request: Request, tripId: string, itemId?: string) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "The itinerary is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to update the itinerary.");
    if (request.method === "DELETE" && itemId) {
      await writeItinerary(user.uid, tripId, { kind: "delete", itemId });
      return new NextResponse(null, { status: 204, headers: privateHeaders });
    }

    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const changes = parseItineraryChanges(await request.json().catch(() => null), !itemId);
    if (itemId) {
      const item = await writeItinerary(user.uid, tripId, { kind: "edit", itemId, changes });
      return NextResponse.json({ data: item }, { headers: privateHeaders });
    }
    const submissionKey = request.headers.get("Idempotency-Key")?.toLowerCase();
    if (!submissionKey || !tripSubmissionKeyPattern.test(submissionKey)) {
      return tripProblem(400, "INVALID_REQUEST", "A valid Idempotency-Key is required.");
    }
    const item = await writeItinerary(user.uid, tripId, { kind: "create", changes, submissionKey });
    return NextResponse.json({ data: item }, { status: 201, headers: privateHeaders });
  } catch (error) {
    return itineraryError(error);
  }
}
