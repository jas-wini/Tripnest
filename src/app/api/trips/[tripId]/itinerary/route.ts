import { NextResponse } from "next/server";
import { getTripApiUser } from "@/server/auth";
import { listItinerary } from "@/server/itinerary";
import { changeItinerary, itineraryError } from "@/server/itinerary-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getTripForMember } from "@/server/trips";

type Context = { params: Promise<{ tripId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view the itinerary.");
    const { tripId } = await params;
    const trip = await getTripForMember(user.uid, tripId);
    if (!trip) return tripProblem(404, "NOT_FOUND", "Trip not found.");

    const search = new URL(request.url).searchParams;
    const rawLimit = search.get("limit") ?? "20";
    const limit = Number(rawLimit);
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a limit from 1 to 100.");
    }
    const data = await listItinerary(trip.id, {
      limit, from: search.get("from") ?? undefined, to: search.get("to") ?? undefined,
      cursor: search.get("cursor") ?? undefined,
    });
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return itineraryError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  return changeItinerary(request, (await params).tripId);
}
