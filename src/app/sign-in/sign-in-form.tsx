"use client";

import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { inviteContinuationPath, inviteTokenPattern } from "@/lib/trip-invite";
import { createSession, getClientAuth } from "./firebase-client";
import { afterSignIn, signInPath } from "./return-path";
import styles from "./sign-in.module.css";

const emailStorageKey = "tripnest.emailForSignIn";
const pendingLinkStorageKey = "tripnest.pendingEmailSignInLink";
const resendDelay = 30;

function rememberedEmail(value?: string) {
  try {
    if (value === "") window.localStorage.removeItem(emailStorageKey);
    else if (value) window.localStorage.setItem(emailStorageKey, value);
    else return window.localStorage.getItem(emailStorageKey) ?? "";
  } catch {
    // Browsers with storage disabled can still complete sign-in by entering the email.
  }
  return "";
}

function firebaseCode(error: unknown) {
  return error instanceof FirebaseError ? error.code : "";
}

function readPendingLink() {
  try {
    return window.sessionStorage.getItem(pendingLinkStorageKey) ?? "";
  } catch {
    return "";
  }
}

function updatePendingLink(link: string) {
  try {
    if (link) window.sessionStorage.setItem(pendingLinkStorageKey, link);
    else window.sessionStorage.removeItem(pendingLinkStorageKey);
  } catch {
    // With storage disabled, keep a valid incoming link in the URL until it is cleared.
    if (link) return;
  }

  if (new URLSearchParams(window.location.search).has("oobCode")) {
    window.history.replaceState(null, "", signInPath(afterSignIn(window.location.search)));
  }
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" fill="#EA4335" />
    </svg>
  );
}

export function SignInForm() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [sentInviteReference, setSentInviteReference] = useState("");
  const [resendRequested, setResendRequested] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [emailLink, setEmailLink] = useState("");
  const [busy, setBusy] = useState<"google-popup" | "google" | "email" | null>(null);
  const [error, setError] = useState("");
  const [invalidEmail, setInvalidEmail] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const hasIncomingLink = new URLSearchParams(window.location.search).has("oobCode");
    const link = hasIncomingLink ? window.location.href : readPendingLink();
    if (!link) return;

    try {
      if (!isSignInWithEmailLink(getClientAuth(), link)) {
        updatePendingLink("");
        setError("This sign-in link is invalid. Request a new one below.");
        return;
      }
      updatePendingLink(link);
      setEmailLink(link);
      setEmail(rememberedEmail());
    } catch {
      updatePendingLink("");
      setError("Email sign-in is unavailable right now. Reopen the link from your email to try again later.");
    }
  }, []);

  useEffect(() => {
    if (!sentTo) return;
    heading.current?.focus();
  }, [sentTo]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  const googleAttempt = useRef<{ cancelled: boolean } | null>(null);
  const emailField = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (googleAttempt.current) googleAttempt.current.cancelled = true;
  }, []);

  function switchToEmail() {
    const attempt = googleAttempt.current;
    if (!attempt) return;
    attempt.cancelled = true;
    googleAttempt.current = null;
    setBusy(null);
    emailField.current?.focus();
  }

  async function handleGoogle() {
    if (busy !== null) return;
    const attempt = { cancelled: false };
    googleAttempt.current = attempt;
    setError("");
    setInvalidEmail(false);
    setBusy("google-popup");
    try {
      const provider = new GoogleAuthProvider();
      if (afterSignIn(window.location.search).toLowerCase().startsWith("/continue-invite/")) {
        provider.setCustomParameters({ prompt: "select_account" });
      }
      // A cancelled popup can still resolve. Keep its Firebase state separate
      // from email sign-in and only exchange a credential from the active attempt.
      const auth = getClientAuth("google");
      const credential = await signInWithPopup(auth, provider);
      if (attempt.cancelled) {
        if (!googleAttempt.current && auth.currentUser === credential.user) await signOut(auth);
        return;
      }
      googleAttempt.current = null;
      setBusy("google");
      await createSession(credential, auth);
      rememberedEmail("");
      window.location.replace(afterSignIn(window.location.search));
    } catch (failure) {
      if (attempt.cancelled) return;
      googleAttempt.current = null;
      const code = firebaseCode(failure);
      setError(
        code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
          ? "Google sign-in was cancelled. Try again or use email."
          : code === "auth/popup-blocked"
            ? "Your browser blocked the Google sign-in window. Allow pop-ups or use email."
            : "Google sign-in is unavailable right now. Try again or use email.",
      );
      setBusy(null);
    }
  }

  async function sendLink(address: string, savedReference = "") {
    setError("");
    setBusy("email");
    try {
      let destination = afterSignIn(window.location.search);
      let reference = savedReference || (destination.toLowerCase().startsWith("/continue-invite/")
        ? destination.slice("/continue-invite/".length)
        : "");
      const resendInvite = !!reference;
      const joinInvite = !resendInvite && destination.toLowerCase().startsWith("/join/");
      if (joinInvite || resendInvite) {
        const response = await fetch("/api/invites/continuation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(joinInvite
            ? { token: destination.slice("/join/".length), email: address }
            : { reference, email: address }),
        });
        if (response.status === 410) {
          setError("This invite is unavailable. Ask the organizer for a fresh link.");
          return;
        }
        if (!response.ok) throw new Error("Could not preserve the invitation.");
        if (joinInvite) {
          const { data } = await response.json();
          if (typeof data?.reference !== "string" || !inviteTokenPattern.test(data.reference)) {
            throw new Error("Invalid invitation continuation.");
          }
          reference = data.reference;
          destination = inviteContinuationPath(reference);
        }
      }
      if (!resendInvite) {
        await sendSignInLinkToEmail(getClientAuth(), address, {
          url: new URL(signInPath(destination), window.location.origin).href,
          handleCodeInApp: true,
        });
      }
      rememberedEmail(address);
      setSentTo(address);
      setSentInviteReference(reference);
      setResendRequested(resendInvite);
      setRemaining(resendDelay);
      setRetryAt(Date.now() + resendDelay * 1000);
    } catch (failure) {
      setError(firebaseCode(failure) === "auth/too-many-requests"
        ? "Too many requests. Wait a while before sending another link."
        : "We couldn’t send a sign-in link. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy !== null) return;
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setInvalidEmail(true);
      setError("Enter a full email address, like name@example.com.");
      return;
    }
    if (!emailLink) {
      await sendLink(address);
      return;
    }

    setBusy("email");
    setError("");
    let credential;
    try {
      credential = await signInWithEmailLink(getClientAuth(), address, emailLink);
    } catch (failure) {
      const code = firebaseCode(failure);
      if (code === "auth/expired-action-code" || code === "auth/invalid-action-code") {
        updatePendingLink("");
        setEmailLink("");
        rememberedEmail("");
        setError("That sign-in link has expired or was already used. Enter your email to get a new one.");
      } else if (code === "auth/invalid-email" || code === "auth/user-mismatch") {
        setInvalidEmail(true);
        setError("Enter the same email address you used to request this link.");
      } else {
        setError("We couldn’t complete sign-in. Please try again.");
      }
      setBusy(null);
      return;
    }

    updatePendingLink("");
    setEmailLink("");
    rememberedEmail("");
    try {
      await createSession(credential);
      window.location.replace(afterSignIn(window.location.search));
    } catch {
      setError("Your sign-in link was used, but we couldn’t start your session. Select Email me a sign-in link to request a fresh link.");
      setBusy(null);
    }
  }

  if (sentTo) {
    return (
      <section className={styles.card} aria-labelledby="check-email-title">
        <span className={styles.envelope} aria-hidden="true">✉</span>
        <h1 id="check-email-title" ref={heading} tabIndex={-1}>Check your email</h1>
        {resendRequested ? (
          <p>If the address matches an active invitation, a sign-in link will be sent. If it doesn’t arrive, reopen the original trip invite.</p>
        ) : (
          <p>We sent a sign-in link to <strong>{sentTo}</strong>.</p>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button className={styles.secondary} type="button" disabled={remaining > 0 || busy !== null} onClick={() => void sendLink(sentTo, sentInviteReference)}>
            {busy === "email" ? "Sending…" : "Resend link"}
          </button>
          {remaining > 0 && <span>Available in {remaining}s</span>}
        </div>
        <button className={styles.textButton} type="button" onClick={() => { setSentTo(""); setEmail(""); setError(""); }} disabled={busy !== null}>
          Use a different email
        </button>
        <p className={styles.note}>Didn’t get it? Check spam or promotions.</p>
      </section>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">{emailLink ? "Finish signing in" : "Sign in to Tripnest"}</h1>
      <p>{emailLink
        ? "Confirm the email address you used to request this link."
        : "Plan trips together: itinerary, tasks, expenses and photos in one place."}</p>
      {error && !invalidEmail && <p className={styles.error} role="alert">{error}</p>}
      {!emailLink && (
        <>
          <button className={styles.google} type="button" disabled={busy !== null} onClick={handleGoogle}>
            <GoogleMark />
            {(busy === "google" || busy === "google-popup") ? "Signing in…" : "Continue with Google"}
          </button>
          {busy === "google-popup" && <button className={styles.textButton} type="button" onClick={switchToEmail}>
            Cancel Google sign-in and use email
          </button>}
          <div className={styles.divider}>or with email</div>
        </>
      )}
      <form className={styles.form} onSubmit={handleEmail} method="post" noValidate>
        <label htmlFor="sign-in-email">Email address</label>
        <input
          ref={emailField}
          id="sign-in-email"
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          placeholder="alex@example.com"
          required
          value={email}
          aria-invalid={invalidEmail}
          aria-describedby={invalidEmail ? "sign-in-email-error" : emailLink ? undefined : "sign-in-email-help"}
          onChange={(event) => {
            setEmail(event.target.value);
            if (invalidEmail) {
              setInvalidEmail(false);
              setError("");
            }
          }}
        />
        {invalidEmail && <p id="sign-in-email-error" className={styles.error} role="alert">{error}</p>}
        {!emailLink && <p id="sign-in-email-help">We’ll email you a link. No password needed.</p>}
        <button className={styles.primary} type="submit" disabled={busy !== null}>
          {emailLink
            ? busy === "email" ? "Signing in…" : "Finish sign-in"
            : busy === "email" ? "Sending link…" : "Email me a sign-in link"}
          <span aria-hidden="true">→</span>
        </button>
      </form>
      {emailLink ? (
        <button className={styles.textButton} type="button" disabled={busy !== null} onClick={() => {
          updatePendingLink("");
          setEmailLink("");
          setError("");
          setInvalidEmail(false);
        }}>
          Request a new link
        </button>
      ) : (
        <p className={styles.note}><strong>New to Tripnest?</strong> Signing in creates your account.</p>
      )}
    </section>
  );
}
