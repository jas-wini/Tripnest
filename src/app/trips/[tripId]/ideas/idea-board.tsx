"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import { pendingSubmission } from "@/lib/pending-submission";
import type { Idea } from "@/lib/ideas";
import { currencyDigits, decimalToMinor, minorAmount } from "@/lib/money";
import { isCalendarDate } from "@/lib/trip-calendar";
import shell from "../../trip-presentation.module.css";
import styles from "./ideas.module.css";

type Trip = { id: string; currency: string; startDate: string; endDate: string; role: "organizer" | "traveler" };
type Editor = { kind: "suggest" } | { kind: "schedule"; idea: Idea };

const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function VoteButton({ tripId, idea }: { tripId: string; idea: Idea }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [update, setUpdate] = useState<Pick<Idea, "voteCount" | "votedByMe">>();
  const current = update ?? idea;

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/trips/${tripId}/ideas/${idea.id}/vote`, {
        method: current.votedByMe ? "DELETE" : "PUT",
      });
      if (response.status === 401) {
        router.replace(signInPath(`/trips/${tripId}/ideas`));
        return;
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error?.message ?? "Could not update your vote.");
      setUpdate(result.data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update your vote.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button type="button" className={`${shell.headerLink} ${styles.vote}`} aria-pressed={current.votedByMe} disabled={busy} onClick={toggle}>
      {current.votedByMe ? "Voted" : "Vote"} · {current.voteCount}
    </button>
    {error && <p className={shell.error} role="alert">{error}</p>}
  </div>;
}

export function IdeaBoard({ trip, ideas, total }: { trip: Trip; ideas: Idea[]; total: number }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const submissionKeys = useRef(new Map<string, string>());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const organizer = trip.role === "organizer";
  const ideasPath = `/trips/${trip.id}/ideas`;
  const itineraryPath = `/trips/${trip.id}/itinerary`;
  const scheduling = editor?.kind === "schedule";
  const source = scheduling ? editor.idea : undefined;

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal();
  }, [editor]);

  function open(next: Editor) {
    setError("");
    setEditor(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setError("");
    const payload: Record<string, string | null> = {};
    for (const [key, value] of new FormData(event.currentTarget)) {
      const text = String(value).trim();
      if (text) payload[key] = text;
      else if (scheduling && (key === "location" || key === "notes")) payload[key] = null;
    }
    if (payload.cost) {
      const amount = decimalToMinor(payload.cost, trip.currency);
      delete payload.cost;
      if (amount === null) {
        setError(`Enter a valid estimated cost with up to ${currencyDigits(trip.currency)} decimal places.`);
        return;
      }
      payload.estimatedCostMinor = amount;
    }
    if (source) payload.sourceIdeaId = source.id;
    setBusy(true);
    try {
      if (payload.bookingUrl) payload.bookingUrl = new URL(payload.bookingUrl).href;
      const body = JSON.stringify(payload);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = await pendingSubmission(scheduling ? "itinerary" : "idea", trip.id, body, submissionKeys.current);
      headers.set("Idempotency-Key", submission.key);
      const response = await fetch(`/api${scheduling ? itineraryPath : ideasPath}`, { method: "POST", headers, body });
      if (response.status === 401) {
        router.replace(signInPath(ideasPath));
        return;
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setError(result?.error?.message ?? "Could not save. Try again.");
        return;
      }
      if (scheduling) {
        const date = result?.data?.date;
        if (typeof date !== "string" || !isCalendarDate(date)) throw new Error("Missing scheduled date.");
        submission.clear();
        window.location.assign(`${itineraryPath}?${new URLSearchParams({ day: date })}`);
      } else {
        if (typeof result?.data?.id !== "string") throw new Error("Missing saved idea.");
        submission.clear();
        window.location.assign(ideasPath);
      }
      dialog.current?.close();
    } catch {
      setError(scheduling
        ? "Could not confirm the schedule. Submit the same details again to retry safely."
        : "Could not confirm the suggestion. Submit the same details again to retry safely.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={`${shell.panel} ${styles.banner}`}>
        <div>
          <h2>Ideas Wishlist</h2>
          <p>Suggest activities, places to eat, and stops for the trip.</p>
        </div>
        <button type="button" className={shell.action} onClick={() => open({ kind: "suggest" })}>+ Suggest an idea</button>
      </section>
      <div className={styles.board}>
        <aside className={`${shell.panel} ${styles.summary}`}>
          <h2>Group voting</h2>
          <p>Each member can vote once per idea. The organizer chooses what goes on the itinerary.</p>
          <strong>{total} {total === 1 ? "idea" : "ideas"}</strong>
        </aside>
        <section className={styles.feed} aria-label="Trip ideas">
          {!ideas.length && <div className={shell.panel}><p>{total ? "No more ideas on this page." : "No ideas yet. Suggest the first activity."}</p></div>}
          {ideas.map(idea => (
            <article className={`${shell.panel} ${styles.card}`} key={idea.id}>
              <div className={styles.cardMeta}>
                {idea.scheduled && <span className={shell.role}>Scheduled for {dateLabel.format(new Date(idea.scheduled.date))}</span>}
                {idea.estimatedCostMinor !== undefined && <span>Est. {minorAmount(idea.estimatedCostMinor, trip.currency)}</span>}
              </div>
              <h3>{idea.title}</h3>
              {idea.location && <p>{idea.location}</p>}
              {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
              {idea.bookingUrl && <a href={idea.bookingUrl} target="_blank" rel="noopener noreferrer">Booking link</a>}
              <div className={styles.cardFooter}>
                <p>Suggested by <strong>{idea.authorName ?? "Tripnest traveler"}</strong></p>
                <div className={styles.actions}>
                  <VoteButton tripId={trip.id} idea={idea} />
                  {idea.scheduled ? (
                    <Link href={`${itineraryPath}?day=${idea.scheduled.date}`} className={shell.headerLink}>View in itinerary</Link>
                  ) : organizer && (
                    <button type="button" className={shell.action} onClick={() => open({ kind: "schedule", idea })}>Schedule</button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      </div>
      <dialog className={styles.editor} ref={dialog} aria-labelledby="ideas-editor-title" onClose={() => setEditor(null)}
        onCancel={event => { if (busy) event.preventDefault(); }}>
        {editor && <form onSubmit={submit} method="post" key={source?.id ?? "suggest"}>
          <h2 id="ideas-editor-title">{scheduling ? "Schedule idea" : "Suggest an idea"}</h2>
          <fieldset disabled={busy}>
            <label>Title<input name="title" required maxLength={120} defaultValue={source?.title} /></label>
            {scheduling && <div className={styles.formDates}>
              <label>Date<input name="date" type="date" required min={trip.startDate} max={trip.endDate} defaultValue={trip.startDate} /></label>
              <label>Time (optional)<input name="time" type="time" /></label>
            </div>}
            <label>Location (optional)<input name="location" maxLength={160} defaultValue={source?.location} /></label>
            {!scheduling && <>
              <label>Estimated cost ({trip.currency}, optional)<input name="cost" inputMode="decimal" maxLength={20} /></label>
              <label>Booking URL (optional)<input name="bookingUrl" type="url" maxLength={2048} /></label>
            </>}
            <label>Notes (optional)<textarea name="notes" maxLength={2000} rows={3} defaultValue={source?.notes} /></label>
          </fieldset>
          {error && <p className={shell.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={shell.headerLink} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className={shell.action} disabled={busy}>{busy ? "Saving…" : scheduling ? "Add to itinerary" : "Post idea"}</button>
          </div>
        </form>}
      </dialog>
    </>
  );
}
