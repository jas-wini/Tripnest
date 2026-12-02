"use client";

import Image from "next/image";
import { useId } from "react";
import { maxTripCoverBytes, tripCovers, tripCoverTypes, type TripCoverInput, type TripCover } from "@/lib/trip-cover";
import styles from "./trip-cover-picker.module.css";

export type CoverChoice = TripCover | File | null;

export async function encodeTripCover(choice: Exclude<CoverChoice, "upload">): Promise<TripCoverInput> {
  if (!(choice instanceof File)) return choice;
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(choice);
  });
  return { image };
}

export function TripCoverPicker({ value, onChange, disabled, error, onError }: {
  value: CoverChoice; onChange: (cover: CoverChoice) => void; disabled: boolean;
  error: string; onError: (message: string) => void;
}) {
  const group = useId();
  const errorId = `${group}-file-error`;
  return <fieldset className={styles.picker} disabled={disabled}>
    <legend>Trip cover</legend>
    <div className={styles.choices}>
      <label className={styles.option}>
        <input type="radio" name={group} checked={value === null} onChange={() => { onError(""); onChange(null); }} />
        Automatic
      </label>
      {Object.entries(tripCovers).map(([id, cover]) => <label key={id} className={styles.option}>
        <Image src={`/images/${cover.file}`} alt="" width={76} height={50} />
        <span>
          <input type="radio" name={group} checked={value === id} onChange={() => {
            onError("");
            onChange(id as keyof typeof tripCovers);
          }} />
          {cover.label}
        </span>
      </label>)}
    </div>
    <label>
      Upload your own photo
      <input type="file" accept={tripCoverTypes.join(",")} aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        if (!file.size || file.size > maxTripCoverBytes || !tripCoverTypes.includes(file.type)) {
          onError("Choose a JPEG, PNG, or WebP image up to 2 MB.");
          return;
        }
        onError("");
        onChange(file);
      }} />
    </label>
    {value === "upload" && <small>Current cover: uploaded photo</small>}
    {value instanceof File && <small>Selected: {value.name}</small>}
    {error && <div>
      <small id={errorId} role="alert">{error}</small>
      <button type="button" className={styles.keep} onClick={() => onError("")}>Keep previous cover</button>
    </div>}
  </fieldset>;
}
