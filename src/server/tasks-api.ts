import "server-only";
import { NextResponse } from "next/server";
import { tripSubmissionKeyPattern } from "@/lib/trip-input";
import { getTripApiUser, nativeIdToken } from "./auth";
import { TaskProblem, taskChanges, taskCompletion, writeTask } from "./tasks";
import { privateHeaders, tripProblem } from "./trip-api";

export function taskError(error: unknown) {
  return error instanceof TaskProblem
    ? tripProblem(error.status, error.code, error.message)
    : tripProblem(503, "SERVICE_UNAVAILABLE", "Tasks are temporarily unavailable.");
}

export async function taskMutation(request: Request, tripId: string, kind: "create" | "edit" | "complete", id?: string) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Tasks are temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to update tasks.");
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const value: unknown = await request.json().catch(() => null);
    if (kind === "create") {
      const key = request.headers.get("Idempotency-Key")?.toLowerCase();
      if (!key || !tripSubmissionKeyPattern.test(key)) {
        return tripProblem(400, "INVALID_REQUEST", "A valid Idempotency-Key is required.");
      }
      const data = await writeTask(user.uid, tripId, { kind, key, changes: taskChanges(value, true) });
      return NextResponse.json({ data }, { status: 201, headers: privateHeaders });
    }
    if (!id) return tripProblem(404, "NOT_FOUND", "Task not found.");

    const data = await writeTask(user.uid, tripId, kind === "edit"
      ? { kind, id, changes: taskChanges(value, false) }
      : { kind, id, note: taskCompletion(value) });
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return taskError(error);
  }
}
