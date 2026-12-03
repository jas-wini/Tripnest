import "server-only";
import type { ExpenseLedgerKind } from "@/lib/expenses";
import { NextResponse } from "next/server";
import { tripSubmissionKeyPattern } from "@/lib/trip-input";
import { getSessionUser, getTripApiUser, nativeIdToken } from "./auth";
import { ExpenseProblem, parseExpense, writeExpense } from "./expenses";
import { privateHeaders, tripProblem } from "./trip-api";

export function expenseError(error: unknown) {
  return error instanceof ExpenseProblem
    ? tripProblem(error.status, error.code, error.message)
    : tripProblem(503, "SERVICE_UNAVAILABLE", "Expenses are temporarily unavailable.");
}

export async function changeExpense(request: Request, tripId: string, kind: ExpenseLedgerKind, id?: string) {
  const origin = process.env.TRIPNEST_ORIGIN;
  if (!origin) return tripProblem(503, "SERVICE_UNAVAILABLE", "Expenses are temporarily unavailable.");
  if (request.headers.get("Origin") !== origin && !(kind === "personal" && nativeIdToken(request))) return tripProblem(403, "CSRF_FAILED", "Request origin is not allowed.");

  try {
    const user = kind === "personal" ? await getTripApiUser(request) : await getSessionUser();
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to change expenses.");
    if (request.method === "DELETE" && id) {
      await writeExpense(user.uid, tripId, { kind: "delete", id }, kind);
      return new NextResponse(null, { status: 204, headers: privateHeaders });
    }

    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return tripProblem(400, "INVALID_REQUEST", "A JSON request is required.");
    }
    const changes = parseExpense(await request.json().catch(() => null), !id, kind);
    if (id) {
      const data = await writeExpense(user.uid, tripId, { kind: "edit", id, changes }, kind);
      return NextResponse.json({ data }, { headers: privateHeaders });
    }
    const key = request.headers.get("Idempotency-Key")?.toLowerCase();
    if (!key || !tripSubmissionKeyPattern.test(key)) {
      return tripProblem(400, "INVALID_REQUEST", "A valid Idempotency-Key is required.");
    }
    const data = await writeExpense(user.uid, tripId, { kind: "create", changes, key }, kind);
    return NextResponse.json({ data }, { status: 201, headers: privateHeaders });
  } catch (error) {
    return expenseError(error);
  }
}
