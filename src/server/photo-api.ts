import "server-only";
import { getSessionUser } from "./auth";
import { PhotoProblem } from "./photos";
import { tripProblem } from "./trip-api";

export async function photoUser(request?: Request) {
  if (request) {
    const origin = process.env.TRIPNEST_ORIGIN;
    if (!origin) throw new PhotoProblem(503, "SERVICE_UNAVAILABLE", "Photo uploads are temporarily unavailable.");
    if (request.headers.get("Origin") !== origin) throw new PhotoProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
  const user = await getSessionUser();
  if (!user) throw new PhotoProblem(401, "AUTH_REQUIRED", "Sign in to continue.");
  return user;
}

export function photoError(error: unknown) {
  return error instanceof PhotoProblem
    ? tripProblem(error.status, error.code, error.message)
    : tripProblem(503, "SERVICE_UNAVAILABLE", "Photos are temporarily unavailable. Try again.");
}
