import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  getServerAuth,
  isInvalidCredential,
  sessionCookie,
  sessionDuration,
} from "@/server/auth";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };
const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
} as const;

function problem(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message, requestId: randomUUID() } }, { status, headers });
}

function checkOrigin(request: Request) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) {
    return problem(503, "SERVICE_UNAVAILABLE", "Session setup is unavailable.");
  }

  if (request.headers.get("Origin") !== origin) {
    return problem(403, "CSRF_FAILED", "Request origin is not allowed.");
  }
}

export async function POST(request: Request) {
  const rejection = checkOrigin(request);
  if (rejection) return rejection;

  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return problem(400, "INVALID_REQUEST", "A JSON request is required.");
  }

  const body: unknown = await request.json().catch(() => null);
  if (
    !body || typeof body !== "object" || !("idToken" in body) ||
    typeof body.idToken !== "string" || !body.idToken || body.idToken.length > 8192
  ) {
    return problem(400, "INVALID_REQUEST", "A Firebase ID token is required.");
  }

  let stage = "initialize";
  try {
    const auth = getServerAuth();
    stage = "verify-token";
    const user = await auth.verifyIdToken(body.idToken, true);
    if (Date.now() / 1000 - user.auth_time > 5 * 60) {
      return problem(401, "AUTH_REQUIRED", "Sign in again to start a session.");
    }

    stage = "create-cookie";
    const session = await auth.createSessionCookie(body.idToken, {
      expiresIn: sessionDuration * 1000,
    });
    const response = new NextResponse(null, { status: 204, headers });
    response.cookies.set(sessionCookie, session, { ...cookieOptions, maxAge: sessionDuration });
    return response;
  } catch (error) {
    if (isInvalidCredential(error)) {
      return problem(401, "AUTH_REQUIRED", "Sign in again to start a session.");
    }
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" &&
      /^(?:auth\/[a-z-]+|[A-Z][A-Z0-9_]+)$/.test(error.code) ? error.code : "unknown";
    console.error("Firebase session setup failed", { stage, code });
    return problem(503, "SERVICE_UNAVAILABLE", "Sign-in is temporarily unavailable.");
  }
}

export async function DELETE(request: Request) {
  const rejection = checkOrigin(request);
  if (rejection) return rejection;

  const response = new NextResponse(null, { status: 204, headers });
  response.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
