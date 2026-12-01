"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import { pendingSubmission } from "@/lib/pending-submission";
import shell from "../../trip-presentation.module.css";
import styles from "./people.module.css";

export function InviteEmailForm({ tripId, version, busy, onSendingChange, onInviteChanged }: {
  tripId: string; version: string; busy: boolean; onSendingChange: (sending: boolean) => void; onInviteChanged: () => void;
}) {
  const keys = useRef(new Map<string, string>());
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    onSendingChange(true);
    setError("");
    setMessage("");
    setExpired(false);
    try {
      const recipient = email.trim().toLowerCase();
      const submission = await pendingSubmission("inviteEmail", tripId, JSON.stringify([recipient, version]), keys.current);
      const response = await fetch(`/api/trips/${tripId}/invite/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: recipient, requestId: submission.key, version }),
      });
      if (response.status === 401) {
        setExpired(true);
        return;
      }
      const payload = await response.json();
      if (response.status === 200 && payload?.data?.status === "accepted") {
        submission.clear();
        setEmail("");
        setMessage("Invite accepted for sending.");
      } else if (response.status === 202) {
        setMessage("The email request is still processing. Select Send invite again to check.");
      } else if (payload?.error?.code === "INVITE_CHANGED") {
        onInviteChanged();
      } else {
        if (payload?.error?.code === "INVITE_EMAIL_EXPIRED" || payload?.error?.code === "IDEMPOTENCY_CONFLICT") submission.clear();
        setError(payload?.error?.message ?? "Could not confirm the send. Try again with the same email address.");
      }
    } catch {
      setError("Could not confirm the send. Try again with the same email address.");
    } finally {
      onSendingChange(false);
    }
  }

  return (
    <form className={styles.emailForm} onSubmit={send}>
      <label htmlFor="invite-email">Invite by email</label>
      <div className={styles.emailFields}>
        <input id="invite-email" type="email" required maxLength={254} value={email} disabled={busy}
          onChange={event => { setEmail(event.target.value); setMessage(""); setError(""); }} />
        <button type="submit" className={shell.action} disabled={busy}>{busy ? "Sending…" : "Send invite"}</button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {expired && <p role="alert">Your session expired. <Link href={signInPath(`/trips/${tripId}/people`)}>Sign in</Link> to retry.</p>}
    </form>
  );
}
