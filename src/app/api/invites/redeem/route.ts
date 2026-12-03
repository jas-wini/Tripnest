import { NextResponse } from "next/server";
import { inviteTokenPattern } from "@/lib/trip-invite";
import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { InviteRateLimit, redeemInvite } from "@/server/trips";

export async function POST(request: Request) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Joining trips is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to join this trip.");
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const body = await request.json().catch(() => null);
    if (typeof body?.token !== "string" || !inviteTokenPattern.test(body.token) || Object.keys(body).length !== 1) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid invite token.");
    }
    const trip = await redeemInvite(user, body.token);
    if (!trip) return tripProblem(410, "INVITE_UNAVAILABLE", "This invite is unavailable. Ask the organizer for a fresh link.");
    return NextResponse.json({ data: trip }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof InviteRateLimit) {
      return tripProblem(429, "RATE_LIMITED", "Too many invite attempts. Try again in a few minutes.", {
        "Retry-After": String(error.retryAfter),
      });
    }
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Could not join this trip. Please try again.");
  }
}
