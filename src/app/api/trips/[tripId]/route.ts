import { NextResponse } from "next/server";
import { nextItineraryActivity } from "@/server/itinerary";
import { getSessionUser } from "@/server/auth";
import { getTripForMember } from "@/server/trips";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export async function GET(_request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getSessionUser();
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to open this trip.");
    const { tripId } = await params;
    const trip = await getTripForMember(user.uid, tripId);
    if (!trip) return tripProblem(404, "NOT_FOUND", "Trip not found.");
    return NextResponse.json({ data: { ...trip, nextActivity: await nextItineraryActivity(trip.id), upcomingTasks: [] } }, { headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "This trip is temporarily unavailable.");
  }
}
