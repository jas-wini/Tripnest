import { NextResponse } from "next/server";
import { tripSubmissionKeyPattern } from "@/lib/trip-input";
import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { InviteEmailProblem, sendInviteEmail } from "@/server/invite-email";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export async function POST(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Email invitations are temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to send an invite.");
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const requestId = typeof body?.requestId === "string" ? body.requestId.toLowerCase() : "";
    const version = body?.version;
    if (email.length > 254 || !/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(email)) {
      return tripProblem(422, "VALIDATION_FAILED", "Enter a valid email address.");
    }
    if (!tripSubmissionKeyPattern.test(requestId) || typeof version !== "string" || !/^[0-9a-f]{24}$/.test(version)) {
      return tripProblem(400, "INVALID_REQUEST", "An email request ID and invite version are required.");
    }
    const status = await sendInviteEmail(user.uid, (await params).tripId, email, requestId, version, origin);
    return NextResponse.json({ data: { requestId, status } }, { status: status === "accepted" ? 200 : 202, headers: privateHeaders });
  } catch (error) {
    if (error instanceof InviteEmailProblem) {
      return tripProblem(error.status, error.code, error.message, error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined);
    }
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Email acceptance could not be confirmed. Retry the same send.");
  }
}
