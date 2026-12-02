"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { AlbumPhoto } from "@/lib/photos";
import shell from "../../trip-presentation.module.css";
import styles from "./photos.module.css";
import { UploadPhotos } from "./upload-photos";

type Page = { items: AlbumPhoto[]; nextCursor: string | null };

export function PhotoAlbum({ tripId, initial, canUpload }: { tripId: string; initial: Page; canUpload: boolean }) {
  const api = `/api/trips/${tripId}/photos`;
  const router = useRouter();
  const viewer = useRef<HTMLDialogElement>(null);
  const [extra, setExtra] = useState<Page>();
  const [selected, setSelected] = useState<string>();
  const [deleted, setDeleted] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState("");
  const [viewerError, setViewerError] = useState("");
  const rows = [...initial.items, ...(extra?.items ?? [])];
  const items = rows.filter((photo, index) => !deleted.includes(photo.id) && rows.findIndex(item => item.id === photo.id) === index);
  const cursor = extra ? extra.nextCursor : initial.nextCursor;
  const index = items.findIndex(photo => photo.id === selected);
  const selectedPhoto = items[index];

  function open(id: string) {
    setSelected(id);
    setConfirmDelete(false);
    setViewerError("");
    if (!viewer.current?.open) viewer.current?.showModal();
  }

  async function more() {
    if (!cursor || paging) return;
    setPaging(true);
    setError("");
    try {
      const response = await fetch(`${api}?${new URLSearchParams({ cursor })}`);
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      setExtra(current => ({ items: [...(current?.items ?? []), ...data.items], nextCursor: data.nextCursor }));
    } catch {
      setError("Could not load more photos. Try again.");
    } finally {
      setPaging(false);
    }
  }

  async function remove() {
    if (!selectedPhoto || busy) return;
    setBusy(true);
    setViewerError("");
    try {
      const response = await fetch(`${api}/${selectedPhoto.id}`, { method: "DELETE" });
      if (response.status !== 204) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? "Could not delete the photo. Try again.");
      }
      setDeleted(current => [...current, selectedPhoto.id]);
      viewer.current?.close();
      router.refresh();
    } catch (error) {
      setViewerError(error instanceof Error ? error.message : "Could not delete the photo.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className={styles.heading}>
      <div><h2>Photos</h2><p>Only current trip members can see this album.</p></div>
      {canUpload && <UploadPhotos api={api} onPublish={() => { setExtra(undefined); router.refresh(); }} />}
    </div>
    {!canUpload && <p role="status">Photo storage is not configured yet.</p>}
    {items.length ? <ul className={styles.album}>{items.map(photo => <li key={photo.id}>
      <button type="button" className={styles.tile} onClick={() => open(photo.id)}>
        {/* Protected photo URLs must go straight to the browser with its session cookie. */}
        <img src={photo.contentUrl} alt={photo.caption ?? ""} loading="lazy" />
        <span><strong>{photo.caption || "Trip photo"}</strong><small>Uploaded by {photo.uploader}</small></span>
      </button>
    </li>)}</ul> : <section className={shell.panel}><h3>No photos yet</h3><p>Upload the first photos to start the trip album.</p></section>}
    {cursor && <button type="button" className={shell.headerLink} disabled={paging} onClick={more}>{paging ? "Loading…" : "More photos"}</button>}
    {error && <p role="alert">{error}</p>}

    <dialog className={`${styles.dialog} ${styles.viewer}`} ref={viewer} aria-labelledby="photo-viewer-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      {selectedPhoto && <>
        <div className={styles.heading}>
          <h2 id="photo-viewer-title">{selectedPhoto.caption || "Trip photo"}</h2>
          <button type="button" className={shell.headerLink} disabled={busy} onClick={() => viewer.current?.close()}>Close</button>
        </div>
        <img src={selectedPhoto.contentUrl} alt={selectedPhoto.caption ?? "Trip photo"} />
        <p>Uploaded by {selectedPhoto.uploader}</p>
        <div className={styles.actions}>
          <button type="button" className={shell.headerLink} disabled={busy || index < 1} onClick={() => open(items[index - 1].id)}>Previous</button>
          <button type="button" className={shell.headerLink} disabled={busy || index >= items.length - 1} onClick={() => open(items[index + 1].id)}>Next</button>
          <a className={shell.headerLink} href={selectedPhoto.contentUrl} download>Download</a>
          {selectedPhoto.canDelete && !confirmDelete && <button type="button" className={shell.headerLink} onClick={() => setConfirmDelete(true)}>Delete photo</button>}
        </div>
        {confirmDelete && <div className={styles.confirm}>
          <p>Delete this photo from the trip album?</p>
          <div className={styles.actions}>
            <button type="button" className={shell.headerLink} disabled={busy} onClick={() => setConfirmDelete(false)}>Keep photo</button>
            <button type="button" className={shell.action} disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete photo"}</button>
          </div>
        </div>}
        {viewerError && <p role="alert">{viewerError}</p>}
      </>}
    </dialog>
  </>;
}
