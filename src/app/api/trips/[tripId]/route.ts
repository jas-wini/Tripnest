import { NextResponse } from "next/server";
import { nextItineraryActivity } from "@/server/itinerary";
import { upcomingTasks } from "@/server/tasks";
import { getTripApiUser, nativeIdToken } from "@/server/auth";
import { closeTrip, editTrip, getTripForMember, TripEditProblem } from "@/server/trips";
import { InvalidTripCover } from "@/server/trip-cover";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export async function GET(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    const user = await getTripApiUser(request);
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

export async function PATCH(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Trip editing is temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to edit this trip.");
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const data = await editTrip(user.uid, (await params).tripId, await request.json().catch(() => null));
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof InvalidTripCover) return tripProblem(422, "VALIDATION_FAILED", error.message);
    if (error instanceof TripEditProblem) return tripProblem(error.status, error.code, error.message);
    return tripProblem(503, "SERVICE_UNAVAILABLE", "Trip changes could not be confirmed. Try again.");
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Trip settings are temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to close this trip.");
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (action !== "archive" && action !== "delete") {
      return tripProblem(422, "VALIDATION_FAILED", "Choose whether to archive or delete this trip.");
    }
    await closeTrip(user.uid, (await params).tripId, action);
    return new NextResponse(null, { status: 204, headers: privateHeaders });
  } catch (error) {
    if (error instanceof TripEditProblem) return tripProblem(error.status, error.code, error.message);
    return tripProblem(503, "SERVICE_UNAVAILABLE", "The change could not be confirmed. Try again.");
  }
}
