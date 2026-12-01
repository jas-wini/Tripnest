import { ExpensesScreen, type ExpensesPageProps } from "./expenses-screen";

export const metadata = { title: "Personal Expenses | Tripnest" };

export default function ExpensesPage(props: ExpensesPageProps) {
  return ExpensesScreen(props, "personal");
}
