import { NextResponse } from "next/server";
import { inviteTokenPattern } from "@/lib/trip-invite";
import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { createInviteContinuation, InviteRateLimit, resolveInviteContinuation } from "@/server/trips";

function unavailable() {
  return tripProblem(410, "INVITE_UNAVAILABLE", "This invite is unavailable. Ask the organizer for a fresh link.");
}

export async function POST(request: Request) {
  if (request.headers.has("Origin") || request.headers.has("Cookie")) {
    return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return tripProblem(415, "INVALID_REQUEST", "Send JSON trip invite details.");
  }
  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid email address.");
    }
    if (Object.keys(body).length !== 2 || typeof body.token !== "string" || !inviteTokenPattern.test(body.token)) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid invite token.");
    }
    const reference = await createInviteContinuation(body.token, email, { native: true });
    if (!reference) return unavailable();
    return NextResponse.json({ data: { reference } }, { status: 201, headers: privateHeaders });
  } catch (error) {
    if (error instanceof InviteRateLimit) {
      return tripProblem(429, "RATE_LIMITED", "Too many sign-in requests for this invite. Wait a while and try again.", {
        "Retry-After": String(error.retryAfter),
      });
    }
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Invite sign-in is temporarily unavailable.");
  }
}

export async function GET(request: Request) {
  if (!nativeIdToken(request)) return tripProblem(401, "UNAUTHENTICATED", "Sign in to continue.");
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "UNAUTHENTICATED", "Sign in to continue.");
    const reference = new URL(request.url).searchParams.get("reference");
    if (!reference || !inviteTokenPattern.test(reference)) return unavailable();
    const result = await resolveInviteContinuation(reference, user);
    if (result.status === "unavailable") return unavailable();
    if (result.status === "wrong-account") {
      return tripProblem(403, "INVITE_ACCOUNT_MISMATCH", "Use the email address you entered when requesting the link.");
    }
    return NextResponse.json({ data: { token: result.token } }, { headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Invite sign-in is temporarily unavailable.");
  }
}
