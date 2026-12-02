import Image from "next/image";
import { tripCalendar } from "@/lib/trip-calendar";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-button";
import { getSessionUser } from "@/server/auth";
import { featuredTrip, listTrips, tripCursor } from "@/server/trips";
import styles from "./my-trips.module.css";

export const dynamic = "force-dynamic";

type TripSummary = Awaited<ReturnType<typeof listTrips>>["items"][number];

const dates = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});

function DateRange({ trip }: { trip: TripSummary }) {
  const start = new Date(trip.startDate);
  const end = new Date(trip.endDate);
  return (
    <span className={styles.dates}>
      <time dateTime={trip.startDate}>{dates.format(start)}</time>
      {trip.startDate !== trip.endDate && <> – <time dateTime={trip.endDate}>{dates.format(end)}</time></>}
    </span>
  );
}

function TripPhoto({ trip, featured = false }: { trip: TripSummary; featured?: boolean }) {
  const place = trip.destination.split(",")[0].trim().toLowerCase();
  const photos: Record<string, string> = {
    goa: "chapora-river.jpg",
    "north goa": "chapora-river.jpg",
    jaipur: "my-trips-jaipur.jpg",
    kochi: "my-trips-kochi.jpg",
  };
  const photo = Object.hasOwn(photos, place) ? photos[place] : undefined;
  return (
    <div className={styles.photo} aria-hidden="true">
      {photo ? (
        <Image src={`/images/${photo}`} alt="" fill sizes={featured ? "(min-width: 768px) 460px, 90vw" : "112px"} />
      ) : (
        <span>{Array.from(trip.destination)[0]?.toLocaleUpperCase("en")}</span>
      )}
    </div>
  );
}

function Role({ trip }: { trip: TripSummary }) {
  return <span className={`${styles.role} ${trip.role === "organizer" ? styles.organizer : ""}`}>
    {trip.role === "organizer" ? "Organizer" : "Traveler"}
  </span>;
}

function readPageCursor(value: string | string[] | undefined) {
  if (typeof value !== "string") return undefined;
  const [position, featuredId, ...extra] = value.split(".");
  const cursor = tripCursor(position);
  if (!cursor || extra.length || (featuredId !== undefined && !/^[0-9a-f]{24}$/i.test(featuredId))) {
    return undefined;
  }
  return { cursor, featuredId };
}

async function loadTrips(uid: string, today: string, page: ReturnType<typeof readPageCursor>) {
  const featured = page ? null : await featuredTrip(uid, today);
  const featuredId = page ? page.featuredId : featured?.id;
  const { items, nextCursor } = await listTrips(uid, 20, page?.cursor, featuredId);
  return {
    featured,
    featuredId,
    items,
    nextCursor: nextCursor && featuredId ? `${nextCursor}.${featuredId}` : nextCursor,
  };
}

export default async function MyTrips({ searchParams }: { searchParams: Promise<{ cursor?: string | string[]; closed?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const query = await searchParams;
  const cursor = readPageCursor(query.cursor);
  const today = tripCalendar().date;
  const trips = await loadTrips(user.uid, today, cursor).catch(() => null);
  const featured = trips?.featured;
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word: string) => Array.from(word)[0]).join("").toUpperCase();

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.shell}>
          <Link href="/" className={styles.brand}>
            <span className={styles.mark} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M9 11v6m6-6v6" />
                <rect x="3" y="6" width="18" height="15" rx="3.5" />
              </svg>
            </span>
            Tripnest
          </Link>
          <nav className={styles.nav} aria-label="Account navigation">
            <Link href="/my-trips" aria-current="page">My Trips</Link>
            <Link href="/expense-history">Expense history</Link>
          </nav>
          <div className={styles.account}>
            <span className={styles.avatar} aria-hidden="true">{initials}</span>
            <span className={styles.name}>{name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className={`${styles.shell} ${styles.content}`}>
        <div className={styles.heading}>
          <div><h1>My Trips</h1><p>Trips you organize or have joined.</p></div>
          <Link className={styles.create} href="/trips/new"><span aria-hidden="true">+</span> Create trip</Link>
        </div>

        {query.closed === "archive" && <p role="status">Trip archived. Your personal expenses are in <Link href="/expense-history">Expense history</Link>.</p>}
        {query.closed === "delete" && <p role="status">Trip deleted.</p>}

        {!trips && <div className={styles.empty} role="status">
          Trips are temporarily unavailable. <Link href="/my-trips">Try again</Link>
        </div>}
        {trips && !featured && !trips.items.length && !cursor && (
          <div className={styles.empty}>
            <h2>No trips yet</h2>
            <p>Create your first trip to start planning together.</p>
          </div>
        )}

        {featured && !cursor && (
          <section aria-labelledby="featured-heading">
            <h2 id="featured-heading" className={styles.eyebrow}>
              {featured.startDate <= today ? "In progress" : "Next upcoming trip"}
            </h2>
            <article className={styles.featured}>
              <TripPhoto trip={featured} featured />
              <div className={styles.featuredDetails}>
                <div className={styles.cardTop}><span>{featured.destination}</span><Role trip={featured} /></div>
                <h3>{featured.name}</h3>
                <DateRange trip={featured} />
                <Link className={styles.openTrip} href={`/trips/${featured.id}`}>Open trip<span className={styles.srOnly}>: {featured.name}</span></Link>
              </div>
            </article>
          </section>
        )}

        {trips && trips.items.length > 0 && (
          <section aria-labelledby="trip-list-heading">
            <div className={styles.listHeading}>
              <h2 id="trip-list-heading">{trips.featuredId ? "Other trips" : "Past trips"}</h2>
              {!cursor && !trips.nextCursor && <span>{trips.items.length} {trips.items.length === 1 ? "trip" : "trips"}</span>}
            </div>
            <ul className={styles.list}>
              {trips.items.map((trip) => (
                <li key={trip.id} className={styles.card}>
                  <TripPhoto trip={trip} />
                  <div className={styles.cardDetails}>
                    <div className={styles.cardTop}><span>{trip.destination}</span><Role trip={trip} /></div>
                    <h3>{trip.name}</h3>
                    <DateRange trip={trip} />
                    <Link className={styles.openTrip} href={`/trips/${trip.id}`}>Open trip<span className={styles.srOnly}>: {trip.name}</span></Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(cursor || trips?.nextCursor) && (
          <nav className={styles.pagination} aria-label="Trip pages">
            {cursor && <Link href="/my-trips">Newest trips</Link>}
            {trips?.nextCursor && <Link href={`/my-trips?cursor=${trips.nextCursor}`}>Older trips</Link>}
          </nav>
        )}
      </main>
      <footer className={`${styles.shell} ${styles.footer}`}>© {today.slice(0, 4)} Tripnest</footer>
    </div>
  );
}
