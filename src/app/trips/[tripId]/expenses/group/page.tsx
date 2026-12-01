import { ExpensesScreen, type ExpensesPageProps } from "../expenses-screen";

export const metadata = { title: "Group Expenses | Tripnest" };

export default function GroupExpensesPage(props: ExpensesPageProps) {
  return ExpensesScreen(props, "group");
}
