import { inviteEmailEnabled } from "@/server/invite-email";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import { invitePath } from "@/lib/trip-invite";
import { getSessionUser } from "@/server/auth";
import { getActiveInvite, getTripForMember, tripMembers } from "@/server/trips";
import { initials, TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { InviteManagement } from "./invite-management";
import { LeaveTrip } from "./leave-trip";
import styles from "./people.module.css";

export const metadata = { title: "Trip People | Tripnest", referrer: "strict-origin" };

const joinedDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function PeoplePage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(tripId)) notFound();
  const user = await getSessionUser();
  if (!user) redirect(signInPath(`/trips/${tripId}/people`));
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();

  const organizer = trip.role === "organizer";
  const [members, invite] = await Promise.all([
    tripMembers(user.uid, trip.id).catch(() => null),
    organizer ? getActiveInvite(user.uid, trip.id).catch(() => null) : null,
  ]);
  const origin = process.env.TRIPNEST_ORIGIN;
  const activeInvite = origin && invite?.access === "allowed"
    ? invite.invite ? {
      url: invite.invite.token ? new URL(invitePath(invite.invite.token), origin).href : null,
      version: invite.invite.version,
    } : null
    : undefined;
  const root = `/trips/${trip.id}`;
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";

  return (
    <div className={shell.screen}>
      <TripHeader signedIn name={name} />
      <main className={`${shell.shell} ${shell.overview}`}>
        <header className={shell.tripHero}>
          <div className={shell.tripTitle}><h1>{trip.name}</h1><span className={shell.role}>{organizer ? "Organizer" : "Traveler"}</span></div>
          <ul className={shell.metadata}><li>{trip.destination}</li><li>{tripDates(trip.startDate, trip.endDate)}</li><li>{trip.currency}</li></ul>
          <nav className={shell.sections} aria-label="Trip sections">
            <Link href={root}>Overview</Link><Link href={`${root}/ideas`}>Ideas</Link>
            <Link href={`${root}/itinerary`}>Itinerary</Link><Link href={`${root}/tasks`}>Tasks</Link>
            <Link href={`${root}/expenses`}>Expenses</Link><Link href={`${root}/photos`}>Photos</Link>
            <Link href={`${root}/people`} aria-current="page">People</Link>
          </nav>
        </header>

        <div className={styles.grid}>
          <section className={shell.panel} aria-labelledby="trip-members">
            <h2 id="trip-members">Members{members ? ` (${members.length})` : ""}</h2>
            {members ? <ul className={styles.roster}>
              {members.map(member => {
                const displayName = member.displayName || "Tripnest traveler";
                return <li key={member.userId}>
                  <span className={shell.avatar} aria-hidden="true">{initials(displayName)}</span>
                  <div className={styles.member}>
                    <strong>{displayName}{member.userId === user.uid && " (you)"}</strong>
                    {member.joinedAt && <small>Joined {joinedDate.format(member.joinedAt)}</small>}
                  </div>
                  <span className={shell.role}>{member.role === "organizer" ? "Organizer" : "Traveler"}</span>
                </li>;
              })}
            </ul> : <p role="status">Members are temporarily unavailable.</p>}
            {!organizer && <LeaveTrip tripId={trip.id} tripName={trip.name} />}
          </section>
          {organizer && <section className={shell.panel} aria-labelledby="people-invite">
            <h2 id="people-invite">Invite people</h2>
            <InviteManagement tripId={trip.id} initialInvite={activeInvite} emailEnabled={inviteEmailEnabled()} />
          </section>}
        </div>
      </main>
    </div>
  );
}
