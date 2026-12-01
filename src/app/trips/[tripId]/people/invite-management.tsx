"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import shell from "../../trip-presentation.module.css";
import { InviteEmailForm } from "./invite-email-form";
import { InviteCopy } from "../invite-copy";
import styles from "./people.module.css";

type Invite = { url: string | null; version: string };
type Action = "rotate" | "revoke";

export function InviteManagement({ tripId, initialInvite, emailEnabled }: { tripId: string; initialInvite?: Invite | null; emailEnabled: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [invite, setInvite] = useState(initialInvite);
  const url = invite?.url;
  const [confirmation, setConfirmation] = useState<{ action: Action; version: string | null }>();
  const action = confirmation?.action;
  const replacing = confirmation?.version != null;
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const api = `/api/trips/${tripId}/invite`;
  const actionLabel = action === "revoke" ? "Revoke link" : replacing ? "Replace link" : "Create link";

  function open(next: Action) {
    if (sending || invite === undefined) return;
    setConfirmation({ action: next, version: invite?.version ?? null });
    setMessage("");
    setError("");
    dialog.current?.showModal();
  }

  async function refreshLink() {
    if (busy) return;
    setBusy(true);
    setError("");
    setExpired(false);
    try {
      const response = await fetch(api, { cache: "no-store" });
      if (response.status === 401) {
        setExpired(true);
        return;
      }
      if (!response.ok) throw new Error("Invite unavailable.");
      const { data } = await response.json();
      if (data !== null && ((data?.url !== null && typeof data?.url !== "string") || typeof data?.version !== "string")) throw new Error("Invalid invite response.");
      setInvite(data);
      router.refresh();
    } catch {
      setError("Could not refresh the invite link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function changeLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || sending || !confirmation) return;
    setBusy(true);
    setExpired(false);
    try {
      const revoke = action === "revoke";
      const response = await fetch(revoke ? api : `${api}/rotate`, {
        method: revoke ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: confirmation.version }),
      });
      if (response.status === 401) {
        setExpired(true);
        setInvite(undefined);
        return;
      }
      if (response.status === 409) {
        setInvite(undefined);
        setError("The invite link changed. Refresh it before trying again.");
        return;
      }
      if (revoke && response.status === 204) {
        setInvite(null);
        setMessage("Invite link revoked.");
      } else if (!revoke && response.ok) {
        const { data } = await response.json();
        if (typeof data?.url !== "string" || typeof data?.version !== "string") throw new Error("Invalid invite response.");
        setInvite(data);
        setMessage(replacing ? "Invite link replaced." : "Invite link created.");
      } else {
        throw new Error("Invite update unavailable.");
      }
      router.refresh();
    } catch {
      setInvite(undefined);
      setError("Could not confirm the change. Refresh the invite link before trying again.");
    } finally {
      dialog.current?.close();
      setBusy(false);
    }
  }

  return (
    <>
      {invite ? <>
        {url ? <>
          <p>Anyone signed in with this link can join as a traveler.</p>
          <InviteCopy key={url} url={url} />
        </> : <p>This link can’t be copied. Replace it to share a new link.</p>}
        <div className={`${styles.actions} ${styles.inviteActions}`}>
          <button type="button" className={shell.headerLink} disabled={sending} onClick={() => open("rotate")}>Replace link</button>
          <button type="button" className={shell.headerLink} disabled={sending} onClick={() => open("revoke")}>Revoke link</button>
        </div>
        {url && (emailEnabled ? <InviteEmailForm key={invite.version} tripId={tripId} version={invite.version}
          busy={sending} onSendingChange={setSending}
          onInviteChanged={() => {
            setInvite(undefined);
            setMessage("");
            setError("The invite link changed. Refresh it before sending.");
          }} /> : <p>Email invitations are unavailable. You can copy the invite link.</p>)}
      </> : invite === null ? <>
        <p>There’s no active invite link for this trip.</p>
        <button type="button" className={shell.headerLink} disabled={sending} onClick={() => open("rotate")}>Create link</button>
      </> : !expired && <button type="button" className={shell.headerLink} disabled={busy} onClick={refreshLink}>
        {busy ? "Refreshing…" : "Refresh invite link"}
      </button>}
      {expired && <p role="alert">Your session expired. <Link href={signInPath(`/trips/${tripId}/people`)}>Sign in</Link> to manage the invite.</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      <dialog className={styles.dialog} ref={dialog} aria-labelledby="invite-confirm-title"
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <form onSubmit={changeLink}>
          <h2 id="invite-confirm-title">{action === "revoke" ? "Revoke the invite link?" : replacing ? "Replace the invite link?" : "Create an invite link?"}</h2>
          <p className={styles.inviteExplanation}>{replacing
            ? "The current link will stop working, including copies already shared. People who already joined keep their access."
            : "Anyone signed in with the new link can join as a traveler."}</p>
          <div className={styles.actions}>
            <button className={shell.headerLink} type="button" disabled={busy} autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
            <button className={action === "revoke" ? styles.confirm : shell.action} type="submit" disabled={busy}>
              {busy ? "Updating…" : actionLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
