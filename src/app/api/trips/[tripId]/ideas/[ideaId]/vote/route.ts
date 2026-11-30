import { NextResponse } from "next/server";
import { setIdeaVote } from "@/server/ideas";
import { ideaError, requireIdeaMember } from "@/server/ideas-api";
import { privateHeaders } from "@/server/trip-api";

type Context = { params: Promise<{ tripId: string; ideaId: string }> };
async function change(request: Request, { params }: Context) {
  try {
    const { tripId, ideaId } = await params;
    const { user, trip } = await requireIdeaMember(request, tripId, true);
    const data = await setIdeaVote(user.uid, trip.id, ideaId, request.method === "PUT");
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return ideaError(error);
  }
}

export { change as PUT, change as DELETE };
