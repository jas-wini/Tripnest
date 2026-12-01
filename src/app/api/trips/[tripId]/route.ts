import { NextResponse } from "next/server";
import { nextItineraryActivity } from "@/server/itinerary";
import { upcomingTasks } from "@/server/tasks";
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
    const [nextActivity, tasks] = await Promise.all([nextItineraryActivity(trip.id), upcomingTasks(trip.id, user.uid)]);
    return NextResponse.json({ data: { ...trip, nextActivity, upcomingTasks: tasks } }, { headers: privateHeaders });
  } catch {
    return tripProblem(503, "SERVICE_UNAVAILABLE", "This trip is temporarily unavailable.");
  }
}
