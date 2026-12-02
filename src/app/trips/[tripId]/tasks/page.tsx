import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import { taskIdPattern } from "@/lib/tasks";
import { getSessionUser } from "@/server/auth";
import { listItinerary } from "@/server/itinerary";
import { listTasks, TaskProblem } from "@/server/tasks";
import { getTripForMember, tripMembers } from "@/server/trips";
import { TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { TaskBoard } from "./task-board";
import styles from "./tasks.module.css";

export const metadata: Metadata = { title: "Tasks | Tripnest" };

export default async function TasksPage({ params, searchParams }: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<{ view?: string; cursor?: string }>;
}) {
  const { tripId } = await params;
  if (!taskIdPattern.test(tripId)) notFound();
  const root = `/trips/${tripId}`;
  const path = `${root}/tasks`;
  const user = await getSessionUser();
  if (!user) redirect(signInPath(path));
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();
  const query = await searchParams;
  const view = query.view === "mine" || query.view === "todo" || query.view === "done" ? query.view : "all";
  const cursor = typeof query.cursor === "string" ? query.cursor : undefined;
  const firstPage = view === "all" ? path : `${path}?view=${view}`;
  const organizer = trip.role === "organizer";
  const [result, members, itinerary] = await Promise.all([
    listTasks(trip.id, user.uid, {
      mine: view === "mine", status: view === "todo" || view === "done" ? view : undefined, cursor,
    }).catch(error => {
      if (error instanceof TaskProblem && error.code === "INVALID_CURSOR") redirect(firstPage);
      return null;
    }),
    organizer ? tripMembers(user.uid, trip.id).catch(() => null) : [],
    organizer ? listItinerary(trip.id, { limit: 50 }).catch(() => null) : { items: [], nextCursor: null },
  ]);
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${shell.shell} ${shell.overview}`}>
        <header className={shell.tripHero}>
          <div className={shell.tripTitle}><h1>{trip.name}</h1><span className={shell.role}>{organizer ? "Organizer" : "Traveler"}</span></div>
          <ul className={shell.metadata}><li>{trip.destination}</li><li>{tripDates(trip.startDate, trip.endDate)}</li><li>{trip.currency}</li></ul>
          <nav className={shell.sections} aria-label="Trip sections">
            <Link href={root}>Overview</Link>
            <Link href={`${root}/ideas`}>Ideas</Link>
            <Link href={`${root}/itinerary`}>Itinerary</Link>
            <Link href={path} aria-current="page">Tasks</Link>
            <Link href={`/trips/${trip.id}/expenses`}>Expenses</Link>
            <Link href={`/trips/${trip.id}/photos`}>Photos</Link>
            <Link href={`/trips/${trip.id}/people`}>People</Link>
          </nav>
        </header>
        {result ? (
          <TaskBoard tripId={trip.id} uid={user.uid} organizer={organizer} view={view} tasks={result.items}
            progress={result.progress} mineCount={result.mineCount} members={members} itinerary={itinerary} />
        ) : <section className={shell.panel}><h2>Trip checklist</h2><p role="status">Tasks are temporarily unavailable. <Link href={firstPage}>Try again</Link></p></section>}
        {(cursor || result?.nextCursor) && <nav className={styles.filters} aria-label="Task pages">
          {cursor && <Link className={shell.headerLink} href={firstPage}>First tasks</Link>}
          {result?.nextCursor && <Link className={shell.headerLink} href={`${path}?${new URLSearchParams({
            ...(view === "all" ? {} : { view }), cursor: result.nextCursor,
          })}`}>More tasks</Link>}
        </nav>}
      </main>
    </div>
  );
}
