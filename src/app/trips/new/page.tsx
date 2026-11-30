import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { TripForm } from "./trip-form";
import { newTripPath, signInPath } from "../../sign-in/return-path";
import styles from "../trips.module.css";

export default async function NewTrip() {
  if (!(await getSessionUser())) redirect(signInPath(newTripPath));

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div>
          <Link href="/" className={styles.brand}>Tripnest</Link>
          <Link href="/my-trips" className={styles.secondary}>My Trips</Link>
        </div>
      </header>
      <main className={styles.content}>
        <Link href="/my-trips" className={styles.back}>← Back to My Trips</Link>
        <h1>Plan a new trip</h1>
        <p>Pick a destination and dates for your next trip together.</p>
        <TripForm currencies={Intl.supportedValuesOf("currency")} />
      </main>
    </div>
  );
}
