import { after, NextResponse } from "next/server";
import { signInPath } from "@/app/sign-in/return-path";
import { inviteContinuationPath, inviteTokenPattern } from "@/lib/trip-invite";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { createInviteContinuation, refreshInviteContinuationForResend } from "@/server/trips";

async function resend(reference: string, email: string, origin: string) {
  try {
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) return;
    const freshReference = await refreshInviteContinuationForResend(reference, email);
    if (!freshReference) return;

    const endpoint = new URL("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode");
    endpoint.searchParams.set("key", apiKey);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestType: "EMAIL_SIGNIN",
        email,
        continueUrl: new URL(signInPath(inviteContinuationPath(freshReference)), origin).href,
        canHandleCodeInApp: true,
        clientType: "CLIENT_TYPE_WEB",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) console.warn("Firebase declined an invite sign-in resend", response.status);
  } catch {
    console.warn("Invite sign-in resend failed");
  }
}

export async function POST(request: Request) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Invite sign-in is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid email address.");
    }

    if (Object.keys(body).length === 2 && typeof body.reference === "string" && inviteTokenPattern.test(body.reference)) {
      const reference = body.reference;
      after(() => resend(reference, email, origin));
      return new NextResponse(null, { status: 202, headers: privateHeaders });
    }
    if (Object.keys(body).length !== 2 || typeof body.token !== "string" || !inviteTokenPattern.test(body.token)) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid invite token.");
    }

    const reference = await createInviteContinuation(body.token, email);
    if (!reference) return tripProblem(410, "INVITE_UNAVAILABLE", "This invite is unavailable. Ask the organizer for a fresh link.");
    return NextResponse.json({ data: { reference } }, { status: 201, headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Invite sign-in is temporarily unavailable.");
  }
}
