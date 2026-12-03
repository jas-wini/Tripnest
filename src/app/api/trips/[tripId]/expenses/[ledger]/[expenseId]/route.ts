import { NextResponse } from "next/server";
import { getTripApiUser } from "@/server/auth";
import { getExpense } from "@/server/expenses";
import { changeExpense, expenseError } from "@/server/expenses-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";

type Context = { params: Promise<{ tripId: string; ledger: string; expenseId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view expenses.");
    const { tripId, expenseId, ledger } = await params;
    if (ledger !== "personal" && ledger !== "group") return tripProblem(404, "NOT_FOUND", "Expense ledger not found.");
    const data = await getExpense(user.uid, tripId, expenseId, ledger);
    return NextResponse.json({ data }, { headers: privateHeaders });
  } catch (error) {
    return expenseError(error);
  }
}

async function change(request: Request, { params }: Context) {
  const { tripId, expenseId, ledger } = await params;
  if (ledger !== "personal" && ledger !== "group") return tripProblem(404, "NOT_FOUND", "Expense ledger not found.");
  return changeExpense(request, tripId, ledger, expenseId);
}

export { change as PATCH, change as DELETE };
