"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { maxPendingTripKeys, normalizeTripInput, tripSubmissionKeyPattern } from "@/lib/trip-input";
import { newTripPath, signInPath } from "../../sign-in/return-path";
import { encodeTripCover, TripCoverPicker, type CoverChoice } from "../trip-cover-picker";
import styles from "../trips.module.css";

const submissionStoragePrefix = "tripnest.tripSubmission.";

function otherPendingKeys(currentKey: string) {
  const pending = new Map<string, string>();
  try {
    for (let index = sessionStorage.length - 1; index >= 0 && pending.size < maxPendingTripKeys; index--) {
      const storageKey = sessionStorage.key(index);
      if (!storageKey?.startsWith(submissionStoragePrefix)) continue;
      const key = sessionStorage.getItem(storageKey);
      if (key && key !== currentKey && tripSubmissionKeyPattern.test(key)) pending.set(key, storageKey);
    }
  } catch {
    // Browsers with storage disabled have no legacy keys to recover.
  }
  return pending;
}

const destinations = [
  ["Goa, India", "INR"],
  ["North Goa, India", "INR"],
  ["South Goa, India", "INR"],
  ["Kochi, India", "INR"],
  ["Mumbai, India", "INR"],
  ["Singapore", "SGD"],
  ["Dubai, UAE", "AED"],
  ["Lisbon, Portugal", "EUR"],
  ["London, United Kingdom", "GBP"],
  ["New York, United States", "USD"],
];

export function TripForm({ currencies }: { currencies: string[] }) {
  const router = useRouter();
  const submissionKeys = useRef(new Map<string, string>());
  const [destination, setDestination] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [cover, setCover] = useState<CoverChoice>(null);
  const [currency, setCurrency] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = destination.trim().toLowerCase();
  const suggestions = showSuggestions && query
    ? destinations.filter(([name]) => name.toLowerCase().includes(query)).slice(0, 5)
    : [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || coverError) return;
    const data = normalizeTripInput(Object.fromEntries(new FormData(event.currentTarget)));
    setShowSuggestions(false);
    setError("");
    setFields({});
    if (data.endDate && data.endDate < data.startDate) {
      setFields({ endDate: "End date must be on or after the start date." });
      document.getElementById("endDate")?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = JSON.stringify(cover && cover !== "upload" ? { ...data, cover: await encodeTripCover(cover) } : data);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
      const storageKey = submissionStoragePrefix + Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0")
      ).join("");
      let key = submissionKeys.current.get(storageKey);
      if (!key) {
        try {
          key = sessionStorage.getItem(storageKey) ?? undefined;
        } catch {
          // The in-memory key still supports retries on this page.
        }
        key ??= crypto.randomUUID();
        submissionKeys.current.set(storageKey, key);
        try {
          sessionStorage.setItem(storageKey, key);
        } catch {
          // The in-memory key is sufficient while this form remains open.
        }
      }
      const pending = otherPendingKeys(key);
      const headers = new Headers({ "Content-Type": "application/json", "Idempotency-Key": key });
      if (pending.size) headers.set("Pending-Trip-Keys", [...pending.keys()].join(","));
      const response = await fetch("/api/trips", {
        method: "POST",
        headers,
        body,
      });
      if (response.status === 401) {
        router.replace(signInPath(newTripPath));
        return;
      }
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setFields(result?.error?.fields ?? {});
        setError(result?.error?.message ?? "Could not save your trip. Please try again.");
        return;
      }
      submissionKeys.current.delete(storageKey);
      try {
        sessionStorage.removeItem(storageKey);
        const matchedStorageKey = pending.get(response.headers.get("Idempotency-Key") ?? "");
        if (matchedStorageKey) sessionStorage.removeItem(matchedStorageKey);
      } catch {
        // A blocked storage write cannot affect the saved trip.
      }
      router.push("/my-trips");
      router.refresh();
    } catch {
      setError("Could not confirm that your trip was saved. Submit the same details again to retry safely.");
    } finally {
      setBusy(false);
    }
  }

  function fieldError(name: string) {
    return fields[name] && <span id={name + "-error"} className={styles.error} role="alert">{fields[name]}</span>;
  }

  function fieldProps(name: string) {
    return { id: name, name, required: true, "aria-invalid": !!fields[name], "aria-describedby": fields[name] ? name + "-error" : undefined };
  }

  return (
    <form className={styles.form} method="post" onSubmit={submit}>
      <fieldset disabled={busy}>
        <label htmlFor="name">Trip name</label>
        <input {...fieldProps("name")} maxLength={100} placeholder="e.g. Goa Long Weekend" />
        {fieldError("name")}

        <label htmlFor="destination">Destination</label>
        <div className={styles.destination} onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setShowSuggestions(false);
        }} onKeyDown={(event) => {
          if (event.key === "Escape") setShowSuggestions(false);
        }}>
          <input {...fieldProps("destination")} maxLength={150} autoComplete="off"
            placeholder="Search city or region" value={destination}
            onFocus={() => setShowSuggestions(true)}
            onChange={(event) => {
              setDestination(event.target.value);
              setCurrency("");
              setShowSuggestions(true);
            }}
          />
          {suggestions.length > 0 && (
            <ul className={styles.suggestions} aria-label="Destination suggestions">
              {suggestions.map(([name, code]) => (
                <li key={name}>
                  <button type="button" onClick={() => {
                    setDestination(name);
                    setCurrency(code);
                    setShowSuggestions(false);
                  }}>{name}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {fieldError("destination")}
        <small>Choose a suggestion or enter a destination manually.</small>

        <div className={styles.columns}>
          <div>
            <label htmlFor="startDate">Start date</label>
            <input {...fieldProps("startDate")} type="date" />
            {fieldError("startDate")}
          </div>
          <div>
            <label htmlFor="endDate">End date</label>
            <input {...fieldProps("endDate")} type="date" />
            {fieldError("endDate")}
          </div>
        </div>

        <div className={styles.defaults}>
          <label htmlFor="currency">Currency</label>
          <select {...fieldProps("currency")} value={currency} onChange={(event) => setCurrency(event.target.value)}>
            <option value="">Choose a currency</option>
            {currencies.map((code) => <option key={code}>{code}</option>)}
          </select>
          {fieldError("currency")}
          <small>Currency is fixed after the trip is created.</small>
        </div>

        <TripCoverPicker value={cover} onChange={setCover} disabled={busy} error={coverError} onError={setCoverError} />

        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <Link href="/my-trips" className={styles.secondary}>Cancel</Link>
          <button type="submit" className={styles.primary} disabled={busy || Boolean(coverError)}>{busy ? "Creating trip…" : "Create trip"}</button>
        </div>
      </fieldset>
    </form>
  );
}
