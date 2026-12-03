import { NextResponse } from "next/server";
import { getTripApiUser } from "@/server/auth";
import { listTasks } from "@/server/tasks";
import { taskError, taskMutation } from "@/server/tasks-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";
import { getTripForMember } from "@/server/trips";

type Context = { params: Promise<{ tripId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view tasks.");
    const trip = await getTripForMember(user.uid, (await params).tripId);
    if (!trip) return tripProblem(404, "NOT_FOUND", "Trip not found.");
    const query = new URL(request.url).searchParams;
    const rawLimit = query.get("limit") ?? "20";
    const limit = Number(rawLimit);
    const assignedTo = query.get("assignedTo");
    const status = query.get("status");
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100 ||
      (assignedTo !== null && assignedTo !== "me") ||
      (status !== null && status !== "todo" && status !== "done")) {
      return tripProblem(400, "INVALID_REQUEST", "Enter valid task filters and pagination.");
    }
    const data = await listTasks(trip.id, user.uid, {
      mine: assignedTo === "me", status: status ?? undefined, limit, cursor: query.get("cursor") ?? undefined,
    });
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return taskError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  return taskMutation(request, (await params).tripId, "create");
}
