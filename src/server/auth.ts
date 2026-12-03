import "server-only";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { cookies } from "next/headers";

export const sessionCookie = "__Host-tripnest-session";
export const sessionDuration = 5 * 24 * 60 * 60;

export function getServerAuth() {
  const existing = getApps().find((app) => app.name === "tripnest");
  if (existing) return getAuth(existing);

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("Firebase project ID is required.");

  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  if (Boolean(clientEmail) !== Boolean(privateKey)) {
    throw new Error("Set both Firebase Admin credential variables or use Application Default Credentials.");
  }

  const credential = clientEmail && privateKey
    ? cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") })
    : applicationDefault();

  return getAuth(initializeApp({ projectId, credential }, "tripnest"));
}

const invalidCredentials = new Set([
  "auth/argument-error",
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
  "auth/invalid-session-cookie",
  "auth/session-cookie-expired",
  "auth/session-cookie-revoked",
  "auth/user-disabled",
  "auth/user-not-found",
]);

export function isInvalidCredential(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    invalidCredentials.has(error.code)
  );
}

export async function getSessionUser() {
  const session = (await cookies()).get(sessionCookie)?.value;
  if (!session) return null;

  const auth = getServerAuth();
  try {
    return await auth.verifySessionCookie(session, true);
  } catch (error) {
    if (isInvalidCredential(error)) return null;
    throw error;
  }
}

export function nativeIdToken(request: Request) {
  if (request.headers.has("origin") || request.headers.has("cookie")) return null;
  return /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
}

export async function getTripApiUser(request: Request) {
  const token = nativeIdToken(request);
  if (!token) return getSessionUser();

  const auth = getServerAuth();
  try {
    return await auth.verifyIdToken(token, true);
  } catch (error) {
    if (isInvalidCredential(error)) return null;
    throw error;
  }
}
