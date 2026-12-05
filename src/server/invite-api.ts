import "server-only";
import { NextResponse } from "next/server";
import { invitePath } from "@/lib/trip-invite";
import { getTripApiUser, nativeIdToken } from "./auth";
import { inviteEmailEnabled } from "./invite-email";
import { privateHeaders, tripProblem } from "./trip-api";
import { manageInvite } from "./trips";

export function inviteResponse(invite: { token: string | null; createdAt: Date; version: string } | null, origin = process.env.TRIPNEST_ORIGIN) {
  return NextResponse.json({ data: invite ? {
    url: invite.token ? new URL(invitePath(invite.token), origin).href : null,
    createdAt: invite.createdAt,
    version: invite.version,
    emailEnabled: inviteEmailEnabled(),
  } : null }, { headers: privateHeaders });
}

export async function changeInvite(request: Request, tripId: string, action: "rotate" | "revoke") {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Invite management is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to manage the invite.");
    const body = await request.json().catch(() => null);
    const version = body?.version;
    if (version !== null && (typeof version !== "string" || !/^[0-9a-f]{24}$/.test(version))) {
      return tripProblem(400, "INVALID_REQUEST", "An invite version is required.");
    }
    const result = await manageInvite(user.uid, tripId, action, version);
    if (result.access === "missing") return tripProblem(404, "NOT_FOUND", "Trip not found.");
    if (result.access === "forbidden") return tripProblem(403, "FORBIDDEN", "Only the organizer can manage the invite.");
    if (result.access === "conflict") {
      return tripProblem(409, "INVITE_CHANGED", "The invite link changed. Refresh it before trying again.");
    }
    return action === "revoke"
      ? new Response(null, { status: 204, headers: privateHeaders })
      : inviteResponse(result.invite, origin);
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "The invite update could not be confirmed.");
  }
}
