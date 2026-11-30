"use client";

import { useState } from "react";

export function SignOutButton({ destination = "/", label = "Sign out" }: { destination?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleClick() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not end the session.");
      window.location.assign(destination);
    } catch {
      setError("Could not sign out. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <button className="auth-button" type="button" disabled={busy} onClick={handleClick}>
        {busy ? "Signing out…" : label}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
