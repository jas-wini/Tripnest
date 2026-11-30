"use client";

import { useRef, useState } from "react";
import styles from "../trips.module.css";

export function InviteCopy({ url }: { url: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("Invite link copied.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback("Link selected. Copy it using your browser or keyboard.");
    }
  }

  return (
    <div className={styles.inviteShare}>
      <label htmlFor="invite-link">Invite link</label>
      <input ref={field} id="invite-link" value={url} readOnly />
      <button className={styles.primary} type="button" onClick={copy}>Copy invite link</button>
      {feedback && <small role="status">{feedback}</small>}
    </div>
  );
}
