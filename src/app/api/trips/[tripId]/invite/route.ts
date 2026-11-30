import { NextResponse } from "next/server";
import { invitePath } from "@/lib/trip-invite";
import { getSessionUser } from "@/server/auth";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getActiveInvite } from "@/server/trips";

export async function GET(_request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view the invite.");
    const { tripId } = await params;
    const result = await getActiveInvite(user.uid, tripId);
    if (result.access === "missing") return tripProblem(404, "NOT_FOUND", "Trip not found.");
    if (result.access === "forbidden") return tripProblem(403, "FORBIDDEN", "Only the organizer can view the invite.");
    const invite = result.invite;
    return NextResponse.json({ data: invite ? {
      url: new URL(invitePath(invite.token), process.env.TRIPNEST_ORIGIN).href,
      createdAt: invite.createdAt,
    } : null }, { headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "The invite is temporarily unavailable.");
  }
}
