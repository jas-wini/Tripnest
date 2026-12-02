"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import type { TripCover } from "@/lib/trip-cover";
import { encodeTripCover, TripCoverPicker, type CoverChoice } from "../trip-cover-picker";
import styles from "../trip-presentation.module.css";

type Details = { name: string; destination: string; startDate: string; endDate: string };
const fields = [
  { name: "name", label: "Trip name", type: "text", maxLength: 100 },
  { name: "destination", label: "Destination", type: "text", maxLength: 150 },
  { name: "startDate", label: "Start date", type: "date" },
  { name: "endDate", label: "End date", type: "date" },
] as const;

export function EditTrip({ trip }: { trip: Details & { id: string; cover?: TripCover } }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState<Details>(trip);
  const [draft, setDraft] = useState<Details>(trip);
  const [originalCover, setOriginalCover] = useState(trip.cover ?? null);
  const [coverError, setCoverError] = useState("");
  const [cover, setCover] = useState<CoverChoice>(trip.cover ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string }>();
  const [saved, setSaved] = useState(false);
  const path = `/trips/${trip.id}`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || coverError) return;
    const changes = Object.fromEntries(fields.flatMap(({ name }) =>
      draft[name].trim() === original[name] ? [] : [[name, draft[name].trim()]]));
    const coverChanged = cover !== "upload" && cover !== originalCover;
    if (!Object.keys(changes).length && !coverChanged) {
      dialog.current?.close();
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(`/api${path}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(coverChanged ? { ...changes, cover: await encodeTripCover(cover) } : changes),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setError({ message: payload?.error?.message ?? "Could not save the trip changes. Try again.", code: payload?.error?.code });
        return;
      }
      dialog.current?.close();
      setSaved(true);
      router.refresh();
    } catch {
      setError({ message: "Could not confirm the save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button className={styles.headerLink} type="button" onClick={() => {
      setOriginal(trip);
      setDraft(trip);
      setOriginalCover(trip.cover ?? null);
      setCover(trip.cover ?? null);
      setCoverError("");
      setSaved(false);
      setError(undefined);
      dialog.current?.showModal();
    }}>Edit trip</button>
    {saved && <p role="status">Trip updated.</p>}
    <dialog className={styles.editDialog} ref={dialog} aria-labelledby="edit-trip-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <form onSubmit={save}>
        <h2 id="edit-trip-title">Edit trip</h2>
        {fields.map(field => <label key={field.name}>
          {field.label}
          <input name={field.name} type={field.type} required value={draft[field.name]} disabled={busy}
            maxLength={"maxLength" in field ? field.maxLength : undefined}
            onChange={event => setDraft(current => ({ ...current, [field.name]: event.target.value }))} />
        </label>)}
        <TripCoverPicker value={cover} onChange={setCover} disabled={busy} error={coverError} onError={setCoverError} />
        {error && <p className={styles.error} role="alert">{error.message}{" "}
          {error.code === "ACTIVITIES_OUTSIDE_TRIP" && <Link href={`${path}/itinerary`}>Open itinerary</Link>}
          {error.code === "AUTH_REQUIRED" && <Link href={signInPath(path)}>Sign in</Link>}
        </p>}
        <div className={styles.editActions}>
          <button type="button" className={styles.headerLink} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className={styles.action} disabled={busy || Boolean(coverError)}>{busy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
