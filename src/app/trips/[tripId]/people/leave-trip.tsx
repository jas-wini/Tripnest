"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import shell from "../../trip-presentation.module.css";
import styles from "./people.module.css";

export function LeaveTrip({ tripId, tripName }: { tripId: string; tripName: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setExpired(false);
    try {
      const response = await fetch(`/api/trips/${tripId}/members/me`, { method: "DELETE" });
      if (response.status === 204) {
        window.location.replace("/expense-history?left=1");
        return;
      }
      if (response.status === 401) {
        setExpired(true);
      } else {
        const payload = await response.json().catch(() => null);
        setError(payload?.error?.message || "Could not leave the trip. Try again.");
      }
    } catch {
      setError("Could not confirm that you left. Try again.");
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" className={`${shell.headerLink} ${styles.leave}`} onClick={() => {
        setError("");
        setExpired(false);
        dialog.current?.showModal();
      }}>Leave trip</button>
      <dialog className={styles.dialog} ref={dialog} aria-labelledby="leave-title"
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <form onSubmit={submit}>
          <h2 id="leave-title">Leave {tripName}?</h2>
          <ul>
            <li>Your open tasks will be unassigned.</li>
            <li>You’ll lose access to shared trip details, including the itinerary, tasks, and group expenses.</li>
            <li>Your personal expenses and reports stay available in Expense History.</li>
          </ul>
          {expired && <p role="alert">Your session expired. <Link href={signInPath(`/trips/${tripId}/people`)}>Sign in</Link> and try again.</p>}
          {error && <p role="alert">{error}</p>}
          <div className={styles.actions}>
            <button className={shell.headerLink} type="button" disabled={busy} autoFocus onClick={() => dialog.current?.close()}>Stay</button>
            <button className={styles.confirm} type="submit" disabled={busy}>{busy ? "Leaving…" : "Leave trip"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
