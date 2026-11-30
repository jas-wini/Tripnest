import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-button";
import { inviteContinuationPath, invitePath, inviteTokenPattern } from "@/lib/trip-invite";
import { getSessionUser } from "@/server/auth";
import { resolveInviteContinuation } from "@/server/trips";
import { signInPath } from "@/app/sign-in/return-path";
import { TripHeader } from "@/app/trips/trip-presentation";
import styles from "@/app/trips/trip-presentation.module.css";

export default async function ContinueInvite({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  if (!inviteTokenPattern.test(reference)) redirect("/join/expired");
  const signIn = signInPath(inviteContinuationPath(reference));
  const user = await getSessionUser();
  if (!user) redirect(signIn);

  const result = await resolveInviteContinuation(reference, user);
  if (result.status === "ready") redirect(invitePath(result.token));
  if (result.status === "unavailable") redirect("/join/expired");

  return (
    <div className={styles.screen}>
      <TripHeader signedIn />
      <main className={`${styles.shell} ${styles.invitation}`}>
        <section className={`${styles.panel} ${styles.invalidInvite}`} aria-labelledby="switch-account-title">
          <div>
            <h1 id="switch-account-title">Switch accounts to continue</h1>
            <p>Sign in with the email address you used to request this sign-in link.</p>
          </div>
          <SignOutButton destination={signIn} label="Switch account" />
        </section>
      </main>
    </div>
  );
}
