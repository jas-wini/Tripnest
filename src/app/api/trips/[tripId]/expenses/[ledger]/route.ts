import { NextResponse } from "next/server";
import { getSessionUser, getTripApiUser } from "@/server/auth";
import { isExpenseCategory, listExpenses } from "@/server/expenses";
import { changeExpense, expenseError } from "@/server/expenses-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";

type Context = { params: Promise<{ tripId: string; ledger: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tripId, ledger } = await params;
    const user = ledger === "personal" ? await getTripApiUser(request) : await getSessionUser();
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to view expenses.");
    const query = new URL(request.url).searchParams;
    const rawLimit = query.get("limit") ?? "20";
    const limit = Number(rawLimit);
    const category = query.get("category") ?? undefined;
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100 || (category !== undefined && !isExpenseCategory(category))) {
      return tripProblem(400, "INVALID_REQUEST", "Enter valid expense filters and pagination.");
    }
    if (ledger !== "personal" && ledger !== "group") return tripProblem(404, "NOT_FOUND", "Expense ledger not found.");
    const expenseId = ledger === "personal" ? query.get("expense") ?? undefined : undefined;
    const { trip, items, nextCursor, summary, count } = await listExpenses(user.uid, tripId, {
      kind: ledger,
      category: expenseId ? undefined : category, cursor: expenseId ? undefined : query.get("cursor") ?? undefined, expenseId, limit,
    });
    return NextResponse.json({ data: {
      ...(ledger === "personal" ? { trip, count } : {}),
      items, nextCursor, summary: {
        ...summary, byCategory: summary.byCategory.map(({ category, totalMinor }) => ({ category, totalMinor })),
      },
    } }, { headers: privateHeaders });
  } catch (error) {
    return expenseError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const { tripId, ledger } = await params;
  if (ledger !== "personal" && ledger !== "group") return tripProblem(404, "NOT_FOUND", "Expense ledger not found.");
  return changeExpense(request, tripId, ledger);
}
