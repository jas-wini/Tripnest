import { NextResponse } from "next/server";
import { getTripApiUser } from "@/server/auth";
import { listExpenseHistory } from "@/server/expense-history";
import { expenseError } from "@/server/expenses-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export async function GET(request: Request) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view your expense history.");
    const query = new URL(request.url).searchParams;
    const rawLimit = query.get("limit") ?? "20";
    const limit = Number(rawLimit);
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
      return tripProblem(400, "INVALID_REQUEST", "Enter a valid page size.");
    }
    const data = await listExpenseHistory(user.uid, limit, query.get("cursor") ?? undefined);
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return expenseError(error);
  }
}
