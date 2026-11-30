import "server-only";
import { getSessionUser } from "./auth";
import { IdeaProblem } from "./ideas";
import { tripProblem } from "./trip-api";
import { getTripForMember } from "./trips";

export async function requireIdeaMember(request: Request, tripId: string, mutation = false) {
  if (mutation) {
    const origin = process.env.TRIPNEST_ORIGIN;
    if (!origin) throw new IdeaProblem(503, "SERVICE_UNAVAILABLE", "Ideas are temporarily unavailable.");
    if (request.headers.get("Origin") !== origin) throw new IdeaProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
  const user = await getSessionUser();
  if (!user) throw new IdeaProblem(401, "AUTH_REQUIRED", "Sign in to view trip ideas.");
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) throw new IdeaProblem(404, "NOT_FOUND", "Trip not found.");
  return { user, trip };
}

export function ideaError(error: unknown) {
  return error instanceof IdeaProblem
    ? tripProblem(error.status, error.code, error.message)
    : tripProblem(503, "SERVICE_UNAVAILABLE", "Ideas are temporarily unavailable.");
}
