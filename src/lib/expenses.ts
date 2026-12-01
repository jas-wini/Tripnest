export const expenseCategories = {
  flights: "Flights", accommodation: "Accommodation", food: "Food",
  transport: "Transport", activities: "Activities", other: "Other",
} as const;

export type ExpenseCategory = keyof typeof expenseCategories;
export type Expense = {
  id: string;
  description: string;
  amountMinor: string;
  category: ExpenseCategory;
  paymentDate: string;
  itineraryItemId?: string;
  createdBy?: string;
  payerId?: string;
  payerDisplayName?: string;
  activity?: { title: string; date: string };
};

export type ExpenseLedgerKind = "personal" | "group";
export type GroupPayer = { id: string; label: string };
