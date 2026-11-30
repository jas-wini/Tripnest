import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { invitePath, inviteTokenPattern } from "@/lib/trip-invite";
import { getSessionUser } from "@/server/auth";
import { getTripForMember, invitePreview } from "@/server/trips";
import { signInPath } from "../../sign-in/return-path";
import { DestinationFrame, initials, TripHeader, tripDates } from "../../trips/trip-presentation";
import styles from "../../trips/trip-presentation.module.css";
import { JoinButton } from "./join-button";

export const metadata: Metadata = { title: "Join a trip | Tripnest", referrer: "strict-origin" };

export default async function JoinTrip({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [user, preview] = await Promise.all([
    getSessionUser(),
    inviteTokenPattern.test(token) ? invitePreview(token).catch(() => undefined) : null,
  ]);
  if (user && preview && await getTripForMember(user.uid, preview.tripId)) {
    redirect(`/trips/${preview.tripId}`);
  }

  const signIn = signInPath(invitePath(token));
  const name = user ? user.name || user.email?.split("@")[0] || "Tripnest traveler" : undefined;

  return (
    <div className={styles.screen}>
      <TripHeader signedIn={!!user} name={name} signInHref={!user && preview ? signIn : undefined} />
      <main className={`${styles.shell} ${styles.invitation}`}>
        <p className={styles.inviteBadge}>Shared trip invite</p>
        {preview ? (
          <article className={`${styles.panel} ${styles.inviteGrid}`}>
            <div className={styles.inviteDetails}>
              {preview.organizer && <div className={styles.host}>
                <span className={styles.avatar} aria-hidden="true">{initials(preview.organizer)}</span>
                <span><small>Organized by</small><strong>{preview.organizer}</strong></span>
              </div>}
              <h1>You’re invited to <span>{preview.name}</span></h1>
              <dl className={styles.inviteMetadata}>
                <div><dt>Destination</dt><dd>{preview.destination}</dd></div>
                <div><dt>Dates</dt><dd>{tripDates(preview.startDate, preview.endDate)}</dd></div>
              </dl>
              <p className={styles.joined}><strong>{preview.memberCount} {preview.memberCount === 1 ? "member" : "members"}</strong> already joined</p>
              {user ? <JoinButton token={token} /> : (
                <Link className={styles.action} href={signIn}>Sign in to join <span aria-hidden="true">→</span></Link>
              )}
            </div>
            <DestinationFrame destination={preview.destination} context="invite" />
          </article>
        ) : (
          <section className={`${styles.panel} ${styles.invalidInvite}`}>
            <div>
              <h1>{preview === null ? "This invite link no longer works" : "This invite is temporarily unavailable"}</h1>
              <p>{preview === null ? "Ask the organizer for a fresh link." : "Refresh the page to try again."}</p>
            </div>
            <Link className={styles.headerLink} href={user ? "/my-trips" : "/"}>{user ? "Go to My Trips" : "Back to home"}</Link>
          </section>
        )}
      </main>
    </div>
  );
}
