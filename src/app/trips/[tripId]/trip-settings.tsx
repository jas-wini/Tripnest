"use client";

import { useRef, useState } from "react";
import styles from "../trip-presentation.module.css";

type Action = "archive" | "delete";
const labels = { archive: "Archive trip", delete: "Delete trip" };

export function TripSettings({ trip }: { trip: { id: string; name: string } }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function confirm(action: Action) {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/trips/${trip.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      if (response.status === 204) {
        window.location.replace(`/my-trips?closed=${action}`);
        return;
      }
      const payload = await response.json().catch(() => null);
      setError(payload?.error?.message ?? "Could not close the trip. Try again.");
    } catch {
      setError("Could not confirm the change. Try again.");
    }
    setBusy(false);
  }

  return <div>
    <button type="button" className={styles.headerLink} onClick={() => {
      setAction(undefined);
      setError(undefined);
      dialog.current?.showModal();
    }}>Trip settings</button>
    <dialog ref={dialog} className={styles.editDialog} aria-labelledby="trip-settings-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <form onSubmit={event => {
        event.preventDefault();
        if (action && !busy) void confirm(action);
      }}>
        <h2 id="trip-settings-title">{action ? labels[action] : "Trip settings"}</h2>
        {action === "archive" && <p>
          Archive {trip.name}? The trip will disappear from everyone’s My Trips and its invite link will stop working.
          Travelers can still view and download their own expenses from Expense history. This action can’t be undone in Tripnest.
        </p>}
        {action === "delete" && <p>
          Delete {trip.name}? You can only delete a trip if nobody else has joined and there are no recorded expenses.
          Uploaded photos will also be deleted. This action can’t be undone in Tripnest.
        </p>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.editActions}>
          {action ? <>
            <button type="button" className={styles.headerLink} disabled={busy} onClick={() => {
              setAction(undefined);
              setError(undefined);
            }}>Back</button>
            <button type="submit" className={styles.action} disabled={busy}>{busy ? "Working…" : labels[action]}</button>
          </> : <>
            <button type="button" className={styles.headerLink} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="button" className={styles.headerLink} onClick={() => setAction("archive")}>{labels.archive}</button>
            <button type="button" className={styles.headerLink} onClick={() => setAction("delete")}>{labels.delete}</button>
          </>}
        </div>
      </form>
    </dialog>
  </div>;
}
