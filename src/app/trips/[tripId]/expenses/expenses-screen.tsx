import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import type { ExpenseLedgerKind } from "@/lib/expenses";
import { tripCalendar } from "@/lib/trip-calendar";
import { getSessionUser } from "@/server/auth";
import { listItinerary } from "@/server/itinerary";
import { ExpenseProblem, isExpenseCategory, listExpenses } from "@/server/expenses";
import { tripMembers } from "@/server/trips";
import { TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { ExpenseLedger } from "./expense-ledger";
import styles from "./expenses.module.css";

export type ExpensesPageProps = {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ category?: string; cursor?: string; expense?: string }>;
};

export async function ExpensesScreen({ params, searchParams }: ExpensesPageProps, kind: ExpenseLedgerKind) {
  const { tripId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(tripId)) notFound();
  const root = `/trips/${tripId}`;
  const personalPath = `${root}/expenses`;
  const groupPath = `${personalPath}/group`;
  const path = kind === "group" ? groupPath : personalPath;
  const title = kind === "group" ? "Group Expenses" : "Personal Expenses";
  const query = await searchParams;
  const expenseId = typeof query.expense === "string" && /^[0-9a-f]{24}$/i.test(query.expense) ? query.expense : undefined;
  const firstPage = expenseId ? `${path}?expense=${expenseId}` : path;
  const user = await getSessionUser();
  if (!user) redirect(signInPath(firstPage));
  const category = !expenseId && isExpenseCategory(query.category) ? query.category : undefined;
  const cursor = !expenseId && typeof query.cursor === "string" ? query.cursor : undefined;
  const resetPath = category ? `${path}?category=${category}` : firstPage;
  const ledger = await listExpenses(user.uid, tripId, { kind, category, cursor, expenseId }).catch(error => {
    if (error instanceof ExpenseProblem && error.status === 404) notFound();
    if (error instanceof ExpenseProblem && error.code === "INVALID_CURSOR") redirect(resetPath);
    return null;
  });
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";
  const [itinerary, members] = await Promise.all([
    ledger?.trip.active ? listItinerary(ledger.trip.id, { limit: 50 }).catch(() => null) : null,
    ledger && kind === "group" ? tripMembers(user.uid, ledger.trip.id).catch(() => null) : null,
  ]);
  const payers = members?.map(member => ({
    id: member.userId,
    label: `${member.displayName || "Tripnest traveler"}${member.userId === user.uid ? " (you)" : member.role === "organizer" ? " (organizer)" : ""}`,
  })) ?? null;

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${shell.shell} ${shell.overview}`}>
        {ledger && (
          <header className={shell.tripHero}>
            <div className={shell.tripTitle}>
              <h1>{ledger.trip.name}</h1>
              <span className={shell.role}>{ledger.trip.archived ? "Archived trip" : ledger.trip.role === "organizer" ? "Organizer" : ledger.trip.active ? "Traveler" : "Former traveler"}</span>
            </div>
            <ul className={shell.metadata}>
              {ledger.trip.destination && <li>{ledger.trip.destination}</li>}
              <li>{tripDates(ledger.trip.startDate, ledger.trip.endDate)}</li><li>{ledger.trip.currency}</li>
            </ul>
            {ledger.trip.active && <nav className={shell.sections} aria-label="Trip sections">
              <Link href={root}>Overview</Link><Link href={`${root}/ideas`}>Ideas</Link>
              <Link href={`${root}/itinerary`}>Itinerary</Link><Link href={`${root}/tasks`}>Tasks</Link>
              <Link href={personalPath} aria-current="page">Expenses</Link>
              <Link href={`${root}/photos`}>Photos</Link>
              <Link href={`${root}/people`}>People</Link>
            </nav>}
          </header>
        )}
        {ledger?.trip.active && <nav className={styles.filters} aria-label="Expense ledgers">
          <Link className={shell.headerLink} href={personalPath} aria-current={kind === "personal" ? "page" : undefined}>Personal Expenses</Link>
          <Link className={shell.headerLink} href={groupPath} aria-current={kind === "group" ? "page" : undefined}>Group Expenses</Link>
        </nav>}
        {ledger ? <ExpenseLedger key={kind} kind={kind} title={title} viewerId={kind === "group" ? user.uid : undefined} payers={payers} path={path} ledger={ledger} itinerary={itinerary} category={category} focusedExpense={Boolean(expenseId)} today={tripCalendar().date} /> : (
          <section className={shell.panel}><h2>{title}</h2><p role="status">{title} are temporarily unavailable. <Link href={resetPath}>Try again</Link></p></section>
        )}
        {(cursor || ledger?.nextCursor) && <nav className={styles.filters} aria-label="Expense pages">
          {cursor && <Link className={shell.headerLink} href={resetPath}>Newest expenses</Link>}
          {ledger?.nextCursor && <Link className={shell.headerLink} href={`${path}?${new URLSearchParams({
            ...(category ? { category } : {}), cursor: ledger.nextCursor,
          })}`}>More expenses</Link>}
        </nav>}
      </main>
    </div>
  );
}
