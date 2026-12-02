import Link from "next/link";
import { redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import { ExpenseReportDownload } from "@/components/expense-report-download";
import { minorAmount } from "@/lib/money";
import { getSessionUser } from "@/server/auth";
import { listExpenseHistory } from "@/server/expense-history";
import { ExpenseProblem } from "@/server/expenses";
import { TripHeader, tripDates } from "../trips/trip-presentation";
import shell from "../trips/trip-presentation.module.css";
import styles from "./expense-history.module.css";

const path = "/expense-history";

export const metadata = { title: "Expense History | Tripnest" };

export default async function ExpenseHistory({ searchParams }: {
  searchParams: Promise<{ cursor?: string | string[]; left?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect(signInPath(path));

  const query = await searchParams;
  const cursor = typeof query.cursor === "string" ? query.cursor : undefined;
  const history = await listExpenseHistory(user.uid, 20, cursor).catch(error => {
    if (error instanceof ExpenseProblem && error.code === "INVALID_CURSOR") redirect(path);
    return null;
  });
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} expenseHistory />
      <main className={`${shell.shell} ${styles.main}`}>
        <header className={styles.heading}>
          <div className={styles.title}><h1>Expense history</h1><span className={shell.role}>Private to you</span></div>
          <p>Your personal expenses across trips.</p>
        </header>
        {query.left === "1" && <p className={shell.panel} role="status">
          You left the trip. Your personal expenses and reports are still available here.
        </p>}
        {!history ? (
          <div className={shell.panel} role="status">
            Expense history is temporarily unavailable. <Link href={path}>Try again</Link>
          </div>
        ) : history.tripCount === 0 ? (
          <div className={shell.panel}>
            <h2>No trip ledgers yet</h2>
            <p>Your personal ledgers appear here when you create or join a trip.</p>
            <Link className={shell.headerLink} href="/my-trips">My Trips</Link>
          </div>
        ) : <>
          <section className={styles.summary} aria-label="Expense history summary">
            <div className={shell.panel}>
              <h2>Total personal spend</h2>
              {history.totals.length ? <ul className={styles.totals}>
                {history.totals.map(({ currency, totalMinor }) => (
                  <li key={currency}><strong>{minorAmount(totalMinor, currency)}</strong> <span>{currency}</span></li>
                ))}
              </ul> : <p>No expenses yet</p>}
            </div>
            <div className={shell.panel}>
              <h2>Trips with expenses</h2>
              <p className={styles.recorded}><strong>{history.recordedTripCount}</strong> of {history.tripCount}</p>
            </div>
          </section>

          <section aria-labelledby="history-ledgers">
            <h2 id="history-ledgers">Trip expense ledgers</h2>
            {!history.items.length && <p>No more ledgers on this page.</p>}
            <ul className={styles.ledgers}>
              {history.items.map(trip => (
                <li key={trip.id} className={`${shell.panel} ${styles.row}`}>
                  <div className={styles.details}>
                    <div className={styles.title}>
                      <h3>{trip.name}</h3>
                      <span className={shell.role}>{trip.status === "archived" ? "Archived trip" : trip.status === "left" ? "You left this trip" : trip.role === "organizer" ? "Organizer" : "Traveler"}</span>
                    </div>
                    <p>{tripDates(trip.startDate, trip.endDate)} · {trip.currency}</p>
                  </div>
                  <div className={styles.spend}>
                    <span>Your spend</span>
                    <strong>{trip.paymentCount ? minorAmount(trip.totalMinor, trip.currency) : "No expenses yet"}</strong>
                  </div>
                  <div className={styles.actions}>
                    <Link className={shell.headerLink} href={`/trips/${trip.id}/expenses`}
                      aria-label={`View personal expenses for ${trip.name}`}>View ledger</Link>
                    {trip.paymentCount > 0 && (
                      <ExpenseReportDownload tripId={trip.id} kind="personal" returnPath={path} label="Download report" />
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {(cursor || history.nextCursor) && <nav className={styles.actions} aria-label="Expense history pages">
              {cursor && <Link className={shell.headerLink} href={path}>Newest trips</Link>}
              {history.nextCursor && <Link className={shell.headerLink} href={`${path}?${new URLSearchParams({ cursor: history.nextCursor })}`}>More trips</Link>}
            </nav>}
          </section>
        </>}
      </main>
    </div>
  );
}
