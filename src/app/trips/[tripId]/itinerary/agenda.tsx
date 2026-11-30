"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ItineraryItem } from "@/lib/itinerary";
import { isCalendarDate } from "@/lib/trip-calendar";
import { signInPath } from "@/app/sign-in/return-path";
import shell from "../../trip-presentation.module.css";
import styles from "./itinerary.module.css";

type Editor = { date: string; item?: ItineraryItem; remove?: boolean };
type Trip = { id: string; startDate: string; endDate: string; role: "organizer" | "traveler" };

const label = new Intl.DateTimeFormat("en-GB", {
  weekday: "long", day: "numeric", month: "short", timeZone: "UTC",
});

function itemTime(time?: string) {
  if (!time) return "Anytime";
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function Agenda({ trip, items, days, defaultDate }: { trip: Trip; items: ItineraryItem[]; days: string[]; defaultDate: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const submissionKeys = useRef(new Map<string, string>());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const organizer = trip.role === "organizer";
  const base = `/api/trips/${trip.id}/itinerary`;

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal();
  }, [editor]);

  function open(value: Editor) {
    setError("");
    setEditor(value);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const item = editor.item;
    const payload = Object.fromEntries([...data].flatMap<[string, string | null]>(([key, value]) => {
      const text = String(value).trim();
      return text ? [[key, text]] : item ? [[key, null]] : [];
    }));
    try {
      const body = JSON.stringify(payload);
      const headers = new Headers({ "Content-Type": "application/json" });
      let storageKey: string | undefined;
      if (!item) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
        storageKey = `tripnest.itinerarySubmission.${trip.id}.` + Array.from(new Uint8Array(digest), byte =>
          byte.toString(16).padStart(2, "0")
        ).join("");
        let key = submissionKeys.current.get(storageKey);
        if (!key) {
          try {
            key = sessionStorage.getItem(storageKey) ?? undefined;
          } catch {
            // The in-memory key still supports retries in this form.
          }
          key ??= crypto.randomUUID();
          submissionKeys.current.set(storageKey, key);
          try {
            sessionStorage.setItem(storageKey, key);
          } catch {
            // Storage may be unavailable in some browsers.
          }
        }
        headers.set("Idempotency-Key", key);
      }
      const response = await fetch(item ? `${base}/${item.id}` : base, {
        method: editor.remove ? "DELETE" : item ? "PATCH" : "POST",
        ...(editor.remove ? {} : { headers, body }),
      });
      if (response.status === 401) {
        router.replace(signInPath(`/trips/${trip.id}/itinerary`));
        return;
      }
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.error?.message ?? "Could not save the itinerary. Try again.");
        return;
      }
      if (editor.remove) {
        dialog.current?.close();
        router.refresh();
        return;
      }

      const result = await response.json();
      const savedDate = result?.data?.date;
      if (typeof savedDate !== "string" || !isCalendarDate(savedDate)) {
        throw new Error("The saved activity date was unavailable.");
      }
      if (storageKey) {
        submissionKeys.current.delete(storageKey);
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          // A blocked storage write cannot affect the saved activity.
        }
      }
      dialog.current?.close();
      window.location.assign(`/trips/${trip.id}/itinerary?${new URLSearchParams({ day: savedDate })}`);
    } catch {
      setError(item
        ? "Could not confirm the change. Refresh the itinerary before trying again."
        : "Could not confirm the save. Submit the same details again to retry safely.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.agendaHeading}>
        <div><h2>Itinerary</h2><p>Times are shown as entered.</p></div>
        {organizer && <button className={shell.action} onClick={() => open({ date: days[0] ?? defaultDate })}>+ Add item</button>}
      </div>
      {!days.length && <p role="status">No more activities on this page.</p>}
      <div className={styles.agenda}>
        {days.map(date => {
          const dayItems = items.filter(item => item.date === date);
          const number = 1 + Math.round((Date.parse(date) - Date.parse(trip.startDate)) / 86_400_000);
          return <section className={styles.day} key={date} aria-labelledby={`day-${date}`}>
            <header className={styles.dayHeader}>
              <div><span className={shell.role}>Day {number}</span><h3 id={`day-${date}`}>{label.format(new Date(date))}</h3></div>
              {organizer && <button className={shell.headerLink} onClick={() => open({ date })}>+ Add item<span className={styles.visuallyHidden}> on {label.format(new Date(date))}</span></button>}
            </header>
            {dayItems.length ? dayItems.map(item => (
              <article className={`${shell.panel} ${styles.item}`} key={item.id}>
                <span className={styles.time}>{itemTime(item.time)}</span>
                <div className={styles.itemContent}>
                  <h4>{item.title}</h4>
                  {item.location && <p>{item.location}</p>}
                  {item.notes && <p className={styles.notes}>{item.notes}</p>}
                </div>
                {organizer && <div className={styles.itemActions}>
                  <button className={shell.headerLink} onClick={() => open({ date, item })} aria-label={`Edit ${item.title}`}>Edit</button>
                  <button className={shell.headerLink} onClick={() => open({ date, item, remove: true })} aria-label={`Remove ${item.title}`}>Remove</button>
                </div>}
              </article>
            )) : <p className={styles.noItems}>Nothing planned yet.</p>}
          </section>;
        })}
      </div>

      {organizer && <dialog className={styles.editor} ref={dialog} aria-labelledby="itinerary-editor-title"
        onClose={() => setEditor(null)} onCancel={event => { if (busy) event.preventDefault(); }}>
        {editor && <form onSubmit={save} method="post" key={editor.item?.id ?? editor.date}>
          <h2 id="itinerary-editor-title">{editor.remove ? "Remove activity?" : editor.item ? "Edit activity" : "Add activity"}</h2>
          {editor.remove ? <p>Remove <strong>{editor.item?.title}</strong> from the itinerary?</p> : <fieldset disabled={busy}>
            <label>Title<input name="title" required maxLength={120} defaultValue={editor.item?.title} /></label>
            <div className={styles.formDates}>
              <label>Date<input name="date" type="date" required min={trip.startDate} max={trip.endDate} defaultValue={editor.date} /></label>
              <label>Time (optional)<input name="time" type="time" defaultValue={editor.item?.time} /></label>
            </div>
            <label>Location (optional)<input name="location" maxLength={160} defaultValue={editor.item?.location} /></label>
            <label>Notes (optional)<textarea name="notes" maxLength={2000} rows={3} defaultValue={editor.item?.notes} /></label>
          </fieldset>}
          {error && <p className={shell.error} role="alert">{error}</p>}
          <div className={styles.itemActions}>
            <button className={shell.headerLink} type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className={shell.action} type="submit" disabled={busy}>{busy ? "Saving…" : editor.remove ? "Remove activity" : "Save activity"}</button>
          </div>
        </form>}
      </dialog>}
    </>
  );
}
