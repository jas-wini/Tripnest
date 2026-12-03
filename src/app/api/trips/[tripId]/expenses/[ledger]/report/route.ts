import { getTripApiUser } from "@/server/auth";
import { renderExpenseReport } from "@/server/expense-report";
import { readExpenseReport } from "@/server/expenses";
import { expenseError } from "@/server/expenses-api";
import { privateHeaders, tripProblem } from "@/server/trip-api";

export const runtime = "nodejs";

type Context = { params: Promise<{ tripId: string; ledger: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await getTripApiUser(request);
    if (!user) return tripProblem(401, "AUTH_REQUIRED", "Sign in to download an expense report.");
    const { tripId, ledger } = await params;
    if (ledger !== "personal" && ledger !== "group") return tripProblem(404, "NOT_FOUND", "Expense ledger not found.");

    const report = await readExpenseReport(user.uid, tripId, ledger);
    const pdf = await renderExpenseReport(report, ledger);
    return new Response(new Uint8Array(pdf), {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="tripnest-${ledger}-expenses.pdf"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return expenseError(error);
  }
}
