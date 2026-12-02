import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import { getSessionUser } from "@/server/auth";
import { IdeaProblem, ideaIdPattern, listIdeas } from "@/server/ideas";
import { getTripForMember } from "@/server/trips";
import { TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { IdeaBoard } from "./idea-board";
import styles from "./ideas.module.css";

export const metadata: Metadata = { title: "Ideas | Tripnest" };

export default async function IdeasPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { tripId } = await params;
  if (!ideaIdPattern.test(tripId)) notFound();
  const path = `/trips/${tripId}/ideas`;
  const user = await getSessionUser();
  if (!user) redirect(signInPath(path));
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();

  const query = await searchParams;
  const cursor = typeof query.cursor === "string" ? query.cursor : undefined;
  const result = await listIdeas(trip.id, user.uid, 20, cursor).catch(error => {
    if (error instanceof IdeaProblem && error.code === "INVALID_CURSOR") redirect(path);
    return null;
  });
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${shell.shell} ${shell.overview}`}>
        <header className={shell.tripHero}>
          <div className={shell.tripTitle}>
            <h1>{trip.name}</h1>
            <span className={shell.role}>{trip.role === "organizer" ? "Organizer" : "Traveler"}</span>
          </div>
          <ul className={shell.metadata}><li>{trip.destination}</li><li>{tripDates(trip.startDate, trip.endDate)}</li><li>{trip.currency}</li></ul>
          <nav className={shell.sections} aria-label="Trip sections">
            <Link href={`/trips/${trip.id}`}>Overview</Link>
            <Link href={path} aria-current="page">Ideas</Link>
            <Link href={`/trips/${trip.id}/itinerary`}>Itinerary</Link>
            <Link href={`/trips/${trip.id}/tasks`}>Tasks</Link>
            <Link href={`/trips/${trip.id}/expenses`}>Expenses</Link>
            <Link href={`/trips/${trip.id}/photos`}>Photos</Link>
            <Link href={`/trips/${trip.id}/people`}>People</Link>
          </nav>
        </header>
        {result ? <IdeaBoard trip={trip} ideas={result.items} total={result.total} /> : (
          <section className={shell.panel}><h2>Ideas Wishlist</h2><p role="status">Ideas are temporarily unavailable. <Link href={path}>Try again</Link></p></section>
        )}
        {(cursor || result?.nextCursor) && <nav className={styles.pages} aria-label="Ideas pages">
          {cursor && <Link href={path} className={shell.headerLink}>Newest ideas</Link>}
          {result?.nextCursor && <Link href={`${path}?${new URLSearchParams({ cursor: result.nextCursor })}`} className={shell.headerLink}>More ideas</Link>}
        </nav>}
      </main>
    </div>
  );
}
