"use client";

import { useRef, useState } from "react";
import { maxPhotoBatch, maxPhotoBytes, photoTypes, type PhotoType } from "@/lib/photos";
import shell from "../../trip-presentation.module.css";
import styles from "./photos.module.css";

type Job = {
  key: string; file: File; caption: string; state: "selected" | "uploading" | "failed" | "invalid" | "done";
  progress: number; error?: string; photoId?: string;
};

function selectFile(file: File, key = crypto.randomUUID(), caption = ""): Job {
  const error = !photoTypes.includes(file.type as PhotoType) ? "Choose a JPEG, PNG or WebP photo."
    : !file.size || file.size > maxPhotoBytes ? "Choose a nonempty photo up to 15 MB." : undefined;
  return { key, file, caption, progress: 0, state: error ? "invalid" : "selected", error };
}

class InvalidPhoto extends Error {}

function uploadError(status: number, message: string) {
  return [413, 415, 422].includes(status) ? new InvalidPhoto(message) : new Error(message);
}

function uploadBytes(url: string, headers: Record<string, string>, file: File, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = 120_000;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) progress(Math.floor(event.loaded / event.total * 100));
    };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Could not upload this photo. Retry it."));
    xhr.onerror = xhr.ontimeout = () => reject(new Error("The upload was interrupted. Retry this photo."));
    xhr.send(file);
  });
}

export function UploadPhotos({ api, onPublish }: { api: string; onPublish: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  function patch(key: string, changes: Partial<Job>) {
    setJobs(current => current.map(job => job.key === key ? { ...job, ...changes } : job));
  }

  function select(files: FileList | null) {
    if (busy || !files?.length) return;
    const selected = Array.from(files);
    setNotice(selected.length > maxPhotoBatch ? "Only the first 20 files were selected." : "");
    setJobs(selected.slice(0, maxPhotoBatch).map(file => selectFile(file)));
  }

  async function upload(selected: Job[]) {
    if (busy || !selected.length) return;
    setBusy(true);
    let published = false;
    try {
      for (const job of selected) {
        let photoId = job.photoId;
        patch(job.key, { state: "uploading", error: undefined, progress: photoId ? 100 : 0 });
        try {
          if (!photoId) {
            const response = await fetch(`${api}/uploads`, {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sizeBytes: job.file.size, contentType: job.file.type, caption: job.caption }),
            });
            const payload = await response.json();
            if (!response.ok) throw uploadError(response.status, payload?.error?.message ?? "Could not start the upload.");
            const data = payload.data;
            await uploadBytes(data.uploadUrl, data.requiredHeaders, job.file, progress => patch(job.key, { progress }));
            photoId = data.photoId;
            patch(job.key, { photoId, progress: 100 });
          }
          const response = await fetch(`${api}/${photoId}/finalize`, { method: "POST" });
          if (response.status === 202) throw new Error("This photo is still processing. Retry in a moment.");
          if (!response.ok) {
            const payload = await response.json().catch(() => null);
            if (response.status === 410 || payload?.error?.code === "UPLOAD_MISSING") photoId = undefined;
            throw uploadError(response.status, payload?.error?.message ?? "Could not publish the photo.");
          }
          published = true;
          patch(job.key, { state: "done", progress: 100 });
        } catch (error) {
          const invalid = error instanceof InvalidPhoto;
          patch(job.key, {
            state: invalid ? "invalid" : "failed", photoId: invalid ? undefined : photoId,
            error: error instanceof Error ? error.message : "Could not upload. Retry this photo.",
          });
        }
      }
    } finally {
      if (published) onPublish();
      setBusy(false);
    }
  }

  const ready = jobs.filter(job => job.state === "selected" && !job.error);
  return <>
    <button type="button" className={shell.action} onClick={() => dialog.current?.showModal()}>Upload photos</button>
    <dialog className={styles.dialog} ref={dialog} aria-labelledby="upload-title" onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id="upload-title">Upload photos</h2>
      <label className={styles.drop} onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault();
        select(event.dataTransfer.files);
      }}>
        <strong>Choose photos or drop them here</strong>
        <span>JPEG, PNG or WebP · up to 15 MB each · up to 20 files</span>
        <input type="file" accept={photoTypes.join(",")} multiple disabled={busy}
          onChange={event => { select(event.target.files); event.target.value = ""; }} />
      </label>
      {notice && <p role="status">{notice}</p>}
      <ul className={styles.jobs}>
        {jobs.map(job => <li key={job.key}>
          <strong>{job.file.name}</strong>
          {(job.state === "selected" || job.state === "failed") && !job.photoId && <label>
            Caption (optional)
            <input maxLength={240} value={job.caption} disabled={busy} onChange={event => patch(job.key, { caption: event.target.value })} />
          </label>}
          {job.state === "uploading" && <>{job.progress < 100 ? `Uploading ${job.progress}%` : "Publishing…"}
            <progress aria-label={`Upload progress for ${job.file.name}`} max={100} value={job.progress} /></>}
          {job.state === "done" && <span role="status">Uploaded</span>}
          {job.error && <span role="status">{job.error}</span>}
          {job.state === "invalid" && <div className={styles.actions}>
            <label>
              Replace file
              <input type="file" accept={photoTypes.join(",")} disabled={busy} onChange={event => {
                const file = event.target.files?.[0];
                if (file) patch(job.key, { ...selectFile(file, job.key, job.caption), photoId: undefined });
                event.target.value = "";
              }} />
            </label>
            <button type="button" className={shell.headerLink} disabled={busy}
              onClick={() => setJobs(current => current.filter(item => item.key !== job.key))}>Remove file</button>
          </div>}
          {job.state === "failed" && <button type="button" className={shell.headerLink} disabled={busy} onClick={() => upload([job])}>Retry</button>}
        </li>)}
      </ul>
      <div className={styles.actions}>
        <button type="button" className={shell.headerLink} disabled={busy} onClick={() => dialog.current?.close()}>{jobs.some(job => job.state === "done") ? "Done" : "Close"}</button>
        {!!ready.length && <button type="button" className={shell.action} disabled={busy} onClick={() => upload(ready)}>Upload {ready.length} {ready.length === 1 ? "photo" : "photos"}</button>}
      </div>
    </dialog>
  </>;
}
