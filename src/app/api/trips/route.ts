import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { maxPendingTripKeys, tripSubmissionKeyPattern } from "@/lib/trip-input";
import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { createTrip, listTrips, tripCursor, TripSubmissionConflict, validateTrip } from "@/server/trips";
import { InvalidTripCover, prepareTripCover } from "@/server/trip-cover";

const headers = { "Cache-Control": "private, no-store" };

function problem(status: number, code: string, message: string, fields?: Record<string, string>) {
  return NextResponse.json({ error: { code, message, requestId: randomUUID(), fields } }, { status, headers });
}

export async function GET(request: Request) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return problem(401, "AUTH_REQUIRED", "Sign in to view your trips.");
    const params = new URL(request.url).searchParams;
    const rawLimit = params.get("limit") ?? "20";
    const rawCursor = params.get("cursor");
    const limit = Number(rawLimit);
    const cursor = rawCursor === null ? undefined : tripCursor(rawCursor);
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100 || cursor === null) {
      return problem(400, "INVALID_CURSOR", "Enter valid pagination parameters.");
    }
    return NextResponse.json({ data: await listTrips(user.uid, limit, cursor) }, { headers });
  } catch {
    return problem(503, "SERVICE_UNAVAILABLE", "Trips are temporarily unavailable.");
  }
}

export async function POST(request: Request) {
  if (!process.env.TRIPNEST_ORIGIN) return problem(503, "SERVICE_UNAVAILABLE", "Trip creation is unavailable.");
  if (request.headers.get("origin") !== process.env.TRIPNEST_ORIGIN && !nativeIdToken(request)) {
    return problem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
  try {
    const user = await getTripApiUser(request);
    if (!user) return problem(401, "AUTH_REQUIRED", "Sign in to create a trip.");
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return problem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const key = request.headers.get("Idempotency-Key")?.toLowerCase();
    if (!key || !tripSubmissionKeyPattern.test(key)) {
      return problem(400, "INVALID_REQUEST", "A valid Idempotency-Key is required.");
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return problem(400, "INVALID_REQUEST", "Enter trip details.");
    }
    const { cover, ...details } = body;
    const result = validateTrip(details);
    if (!result) return problem(400, "INVALID_REQUEST", "Enter trip details.");
    if (Object.keys(result.fields).length) {
      return problem(422, "VALIDATION_FAILED", "Check the highlighted fields.", result.fields);
    }
    const pendingKeys = (request.headers.get("Pending-Trip-Keys") ?? "").split(",", maxPendingTripKeys)
      .map((value) => value.trim().toLowerCase())
      .filter((value) => value !== key && tripSubmissionKeyPattern.test(value));
    const trip = await createTrip(user, result.input, key, pendingKeys, await prepareTripCover(cover));
    return NextResponse.json({ data: trip.summary }, {
      status: 201,
      headers: { ...headers, "Idempotency-Key": trip.key },
    });
  } catch (error) {
    if (error instanceof InvalidTripCover) return problem(422, "VALIDATION_FAILED", error.message);
    if (error instanceof TripSubmissionConflict) {
      return problem(409, "IDEMPOTENCY_CONFLICT", "That submission key was already used for different trip details.");
    }
    return problem(503, "SERVICE_UNAVAILABLE", "Trip creation is temporarily unavailable.");
  }
}
