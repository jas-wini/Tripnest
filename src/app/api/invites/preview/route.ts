import { NextResponse } from "next/server";
import { inviteTokenPattern } from "@/lib/trip-invite";
import { getTripApiUser } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getTripForMember, invitePreview } from "@/server/trips";

export async function POST(request: Request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.token !== "string" || !inviteTokenPattern.test(body.token) || Object.keys(body).length !== 1) {
    return tripProblem(400, "INVALID_REQUEST", "Enter a valid invite token.");
  }
  try {
    const [preview, user] = await Promise.all([invitePreview(body.token), getTripApiUser(request)]);
    if (!preview) return tripProblem(410, "INVITE_UNAVAILABLE", "This invite is unavailable. Ask the organizer for a fresh link.");
    const member = user ? await getTripForMember(user.uid, preview.tripId) : null;
    return NextResponse.json({ data: { ...preview, alreadyJoined: Boolean(member) } }, { headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "The invite is temporarily unavailable. Try again.");
  }
}
