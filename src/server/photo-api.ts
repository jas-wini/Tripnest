import "server-only";
import { getTripApiUser, nativeIdToken } from "./auth";
import { PhotoProblem } from "./photos";
import { tripProblem } from "./trip-api";

export async function photoUser(request: Request, mutation = false) {
  if (mutation) {
    const origin = process.env.TRIPNEST_ORIGIN;
    if (!origin) throw new PhotoProblem(503, "SERVICE_UNAVAILABLE", "Photo uploads are temporarily unavailable.");
    if (request.headers.get("Origin") !== origin && !nativeIdToken(request)) throw new PhotoProblem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
  const user = await getTripApiUser(request);
  if (!user) throw new PhotoProblem(401, "AUTH_REQUIRED", "Sign in to continue.");
  return user;
}

export function photoError(error: unknown) {
  return error instanceof PhotoProblem
    ? tripProblem(error.status, error.code, error.message)
    : tripProblem(503, "SERVICE_UNAVAILABLE", "Photos are temporarily unavailable. Try again.");
}
