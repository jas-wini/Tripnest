import { changeInvite, inviteResponse } from "@/server/invite-api";
import { getTripApiUser } from "@/server/auth";
import { tripProblem } from "@/server/trip-api";
import { getActiveInvite } from "@/server/trips";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view the invite.");
    const { tripId } = await params;
    const result = await getActiveInvite(user.uid, tripId);
    if (result.access === "missing") return tripProblem(404, "NOT_FOUND", "Trip not found.");
    if (result.access === "forbidden") return tripProblem(403, "FORBIDDEN", "Only the organizer can view the invite.");
    return inviteResponse(result.invite);
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "The invite is temporarily unavailable.");
  }
}


export async function DELETE(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  return changeInvite(request, (await params).tripId, "revoke");
}
