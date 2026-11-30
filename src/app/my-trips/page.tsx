import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-button";
import { getSessionUser } from "@/server/auth";
import { listTrips, tripCursor } from "@/server/trips";
import styles from "../trips/trips.module.css";

export const dynamic = "force-dynamic";

export default async function MyTrips({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { cursor } = await searchParams;
  const trips = await listTrips(user.uid, 20, cursor ? tripCursor(cursor) ?? undefined : undefined).catch(() => null);

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div>
          <Link href="/" className={styles.brand}>Tripnest</Link>
          <SignOutButton />
        </div>
      </header>
      <main className={styles.content}>
        <h1>My Trips</h1>
        <Link className={styles.primary} href="/trips/new">Plan a new trip</Link>
        {!trips ? <p role="status">Trips are temporarily unavailable.</p> : trips.items.length === 0 ? (
          <p>You don’t have any trips yet.</p>
        ) : (
          <ul className={styles.cards}>
            {trips.items.map((trip) => (
              <li key={trip.id}>
                <h2>{trip.name}</h2>
                <p>{trip.destination} · {trip.role === "organizer" ? "Organizer" : "Traveler"}</p>
                <p><time dateTime={trip.startDate}>{trip.startDate}</time> to <time dateTime={trip.endDate}>{trip.endDate}</time></p>
              </li>
            ))}
          </ul>
        )}
        {cursor && <Link className={styles.secondary} href="/my-trips">Newest trips</Link>}
        {trips?.nextCursor && <Link className={styles.secondary} href={`/my-trips?cursor=${trips.nextCursor}`}>Older trips</Link>}
      </main>
    </div>
  );
}
