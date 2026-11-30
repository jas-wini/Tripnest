"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { invitePath } from "@/lib/trip-invite";
import { signInPath } from "../../sign-in/return-path";
import styles from "../../trips/trip-presentation.module.css";

export function JoinButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState("");

  async function join() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/invites/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (response.status === 401) {
        router.replace(signInPath(invitePath(token)));
        return;
      }
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 410) setUnavailable(true);
        setError(result.error?.message ?? "Could not join this trip. Please try again.");
        setBusy(false);
        return;
      }
      router.replace(`/trips/${result.data.id}`);
    } catch {
      setError("Could not join this trip. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <button className={styles.action} type="button" onClick={join} disabled={busy || unavailable}>
        {busy ? "Joining…" : "Join trip"} <span aria-hidden="true">→</span>
      </button>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </>
  );
}
