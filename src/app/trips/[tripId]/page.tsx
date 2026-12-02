import Link from "next/link";
import { upcomingTasks } from "@/server/tasks";
import { nextItineraryActivity } from "@/server/itinerary";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { invitePath } from "@/lib/trip-invite";
import { getSessionUser } from "@/server/auth";
import { getActiveInvite, getTripForMember, tripMembers } from "@/server/trips";
import { signInPath } from "../../sign-in/return-path";
import { DestinationFrame, initials, TripHeader, tripDates } from "../trip-presentation";
import styles from "../trip-presentation.module.css";
import { EditTrip } from "./edit-trip";
import { TripSettings } from "./trip-settings";
import { InviteCopy } from "./invite-copy";

export const metadata: Metadata = { title: "Trip Overview | Tripnest", referrer: "strict-origin" };

export default async function TripOverview({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(tripId)) notFound();
  const user = await getSessionUser();
  if (!user) redirect(signInPath(`/trips/${tripId}`));

  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();

  const organizer = trip.role === "organizer";
  const [result, members, nextActivity, tasks] = await Promise.all([
    organizer ? getActiveInvite(user.uid, tripId).catch(() => null) : null,
    tripMembers(user.uid, tripId).catch(() => null),
    nextItineraryActivity(trip.id).catch(() => undefined),
    upcomingTasks(trip.id, user.uid).catch(() => null),
  ]);
  const origin = process.env.TRIPNEST_ORIGIN;
  const url = origin && result?.access === "allowed" && result.invite?.token
    ? new URL(invitePath(result.invite.token), origin).href
    : null;
  const dates = tripDates(trip.startDate, trip.endDate);
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";

  return (
    <div className={styles.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${styles.shell} ${styles.overview}`}>
        <header className={styles.tripHero}>
          <div className={styles.titleRow}>
            <div className={styles.tripTitle}><h1>{trip.name}</h1><span className={styles.role}>{organizer ? "Organizer" : "Traveler"}</span></div>
            {organizer && <div className={styles.editActions}>
              <EditTrip trip={trip} />
              <TripSettings trip={trip} />
              <a href="#invite-heading" className={styles.action}>Invite people</a>
            </div>}
          </div>
          <ul className={styles.metadata}><li>{trip.destination}</li><li>{dates}</li><li>{trip.currency}</li></ul>
          <nav className={styles.sections} aria-label="Trip sections">
            <a href="#overview" aria-current="page">Overview</a>
            <Link href={`/trips/${trip.id}/ideas`}>Ideas</Link>
            <Link href={`/trips/${trip.id}/itinerary`}>Itinerary</Link>
            <Link href={`/trips/${trip.id}/tasks`}>Tasks</Link>
            <Link href={`/trips/${trip.id}/expenses`}>Expenses</Link>
            <Link href={`/trips/${trip.id}/photos`}>Photos</Link>
            <Link href={`/trips/${trip.id}/people`}>People</Link>
          </nav>
        </header>

        <div className={styles.overviewGrid} id="overview">
          <div className={styles.planning}>
            <section className={`${styles.panel} ${styles.activity}`} aria-labelledby="activity-heading">
              <h2 id="activity-heading" className={styles.eyebrow}>Next activity</h2>
              {nextActivity ? (
                <>
                  <strong>{nextActivity.title}</strong>
                  <p>{tripDates(nextActivity.date, nextActivity.date)} · {nextActivity.time ?? "Anytime"}</p>
                  {nextActivity.location && <p>{nextActivity.location}</p>}
                  <Link href={`/trips/${trip.id}/itinerary?day=${nextActivity.date}`}>View in itinerary</Link>
                </>
              ) : <strong>{nextActivity === null ? "Nothing scheduled yet" : "Activities are temporarily unavailable"}</strong>}
            </section>
            <section className={styles.panel} aria-labelledby="tasks-heading">
              <h2 id="tasks-heading">Your upcoming tasks</h2>
              {tasks?.length ? (
                <ul className={styles.upcomingTasks}>
                  {tasks.map(task => <li key={task.id}><strong>{task.title}</strong>{task.dueDate && <small>Due {tripDates(task.dueDate, task.dueDate)}</small>}</li>)}
                </ul>
              ) : <div className={styles.empty}>{tasks === null ? "Tasks are temporarily unavailable." : "No open tasks assigned to you."}</div>}
              <Link className={styles.headerLink} href={`/trips/${trip.id}/tasks?view=mine`}>My tasks</Link>
            </section>
          </div>
          <section className={`${styles.panel} ${styles.facts}`} aria-labelledby="details-heading">
            <DestinationFrame destination={trip.destination} id={trip.id} cover={trip.cover} context="overview" />
            <h2 id="details-heading">Trip facts &amp; details</h2>
            <dl className={styles.factsList}>
              <div><dt>Destination</dt><dd>{trip.destination}</dd></div>
              <div><dt>Travel dates</dt><dd>{dates}</dd></div>
              <div><dt>Currency</dt><dd>{trip.currency}</dd></div>
            </dl>
          </section>
          <section className={`${styles.panel} ${styles.people}`} id="members" aria-labelledby="members-heading">
            <h2 id="members-heading">Members</h2>
            {members ? (
              <ul className={styles.members}>
                {members.map((member) => {
                  const displayName = member.displayName || "Tripnest traveler";
                  return <li key={member.userId}><span className={styles.avatar} aria-hidden="true">{initials(displayName)}</span><div><strong>{displayName}</strong><small>{member.role === "organizer" ? "Organizer" : "Traveler"}</small></div></li>;
                })}
              </ul>
            ) : <p>Members are temporarily unavailable.</p>}
          </section>
          {organizer && (
            <section className={styles.panel} aria-labelledby="invite-heading">
              <h2 id="invite-heading">Invite people</h2>
              {url ? <InviteCopy url={url} /> : <p>{result?.access === "allowed" && !result.invite
                ? "There’s no active invite link for this trip."
                : "The invite link is temporarily unavailable."}</p>}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
