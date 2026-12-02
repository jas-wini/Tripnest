import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isCalendarDate } from "@/lib/trip-calendar";
import { getSessionUser } from "@/server/auth";
import { ItineraryProblem, listItinerary } from "@/server/itinerary";
import { getTripForMember } from "@/server/trips";
import { signInPath } from "@/app/sign-in/return-path";
import { DestinationFrame, TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { Agenda } from "./agenda";
import styles from "./itinerary.module.css";

export const metadata: Metadata = { title: "Itinerary | Tripnest" };

const pageDays = 14;
function addDays(value: string, days: number) {
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function visibleDays(start: string, end: string) {
  const count = Math.min(pageDays, 1 + Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000));
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export default async function ItineraryPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ day?: string; from?: string; cursor?: string }>;
}) {
  const { tripId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(tripId)) notFound();
  const path = `/trips/${tripId}/itinerary`;
  const user = await getSessionUser();
  if (!user) redirect(signInPath(path));
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();

  const query = await searchParams;
  const inRange = (value: unknown): value is string =>
    typeof value === "string" && isCalendarDate(value) && value >= trip.startDate && value <= trip.endDate;
  const day = inRange(query.day) ? query.day : undefined;
  const start = inRange(query.from) ? query.from : trip.startDate;
  const window = visibleDays(start, trip.endDate);
  const end = window.at(-1) ?? start;
  const days = day ? [day] : window;
  const from = day ?? start;
  const to = day ?? end;
  const cursor = typeof query.cursor === "string" ? query.cursor : undefined;
  const result = await listItinerary(trip.id, { from, to, limit: 100, cursor }).catch(error => {
    if (error instanceof ItineraryProblem && cursor) redirect(path + "?" + new URLSearchParams(day ? { day } : { from: start }));
    return null;
  });
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";
  const organizer = trip.role === "organizer";
  const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const activityDays = new Set(result?.items.map(item => item.date));
  const lastActivityDate = result?.items.at(-1)?.date;
  const agendaDays = days.filter(date => cursor
    ? activityDays.has(date)
    : !result?.nextCursor || !lastActivityDate || date <= lastActivityDate);
  const filterStart = day && (day < start || day > end) ? day : start;
  const filterDays = visibleDays(filterStart, trip.endDate);

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${shell.shell} ${shell.overview}`}>
        <Link className={styles.back} href="/my-trips">← Back to My Trips</Link>
        <section className={`${shell.panel} ${styles.banner}`}>
          <div>
            <div className={shell.tripTitle}><h1>{trip.name}</h1><span className={shell.role}>{organizer ? "Organizer" : "Traveler"}</span></div>
            <ul className={shell.metadata}>
              <li>{trip.destination}</li><li>{tripDates(trip.startDate, trip.endDate)}</li><li>{trip.currency}</li>
            </ul>
            <nav className={`${shell.sections} ${styles.tabs}`} aria-label="Trip sections">
              <Link href={`/trips/${trip.id}`}>Overview</Link>
              <Link href={`/trips/${trip.id}/ideas`}>Ideas</Link>
              <Link href={path} aria-current="page">Itinerary</Link>
                <Link href={`/trips/${trip.id}/tasks`}>Tasks</Link>
              <Link href={`/trips/${trip.id}/expenses`}>Expenses</Link>
              <Link href={`/trips/${trip.id}/photos`}>Photos</Link>
            <Link href={`/trips/${trip.id}/people`}>People</Link>
            </nav>
          </div>
          <DestinationFrame destination={trip.destination} id={trip.id} cover={trip.cover} context="overview" />
        </section>

        <nav className={styles.filters} aria-label="Day filters">
          <Link href={path} aria-current={!day && start === trip.startDate ? "page" : undefined}>All days</Link>
          {filterDays.map(date => <Link key={date} href={`${path}?day=${date}&from=${filterStart}`} aria-current={day === date ? "page" : undefined}>{dateLabel.format(new Date(date))}</Link>)}
        </nav>
        {result ? <Agenda trip={trip} items={result.items} days={agendaDays} defaultDate={from} /> : (
          <section className={shell.panel}><h2>Itinerary</h2><p role="status">The itinerary is temporarily unavailable. <Link href={path}>Try again</Link></p></section>
        )}
        <nav className={styles.pages} aria-label="Itinerary pages">
          {cursor && <Link href={`${path}?${new URLSearchParams(day ? { day } : { from: start })}`}>First activities</Link>}
          {!day && start > trip.startDate && <Link href={`${path}?from=${addDays(start, -pageDays) > trip.startDate ? addDays(start, -pageDays) : trip.startDate}`}>Earlier days</Link>}
          {result?.nextCursor && <Link href={`${path}?${new URLSearchParams({ ...(day ? { day } : { from: start }), cursor: result.nextCursor })}`}>More activities</Link>}
          {!day && end < trip.endDate && <Link href={`${path}?from=${addDays(end, 1)}`}>Later days</Link>}
        </nav>
      </main>
    </div>
  );
}
