import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";
import { Image } from "expo-image";
import { launchImageLibraryAsync, type ImagePickerAsset } from "expo-image-picker";
import type { User } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { maxPhotoBatch, maxPhotoBytes, photoTypes, type AlbumPhoto, type PhotoType } from "../../../src/lib/photos";
import { TripApiError, tripApi } from "./api";
import { Button, ErrorText, editorSheet, palette, styles } from "./ui";

type Target = { photoId: string; uploadUrl: string; requiredHeaders: Record<string, string>; expiresAt: string };
type Job = {
  key: string; file: ImagePickerAsset; caption: string; size: number; type: PhotoType;
  state: "selected" | "uploading" | "failed" | "invalid" | "done";
  progress: number; error?: string; target?: Target; staged?: boolean;
};

function photoJob(file: ImagePickerAsset, key = randomUUID(), caption = ""): Job {
  const local = new File(file.uri);
  const size = local.size ?? file.fileSize ?? 0;
  const type = (local.type || file.mimeType) as PhotoType;
  const error = !photoTypes.includes(type) ? "Choose a JPEG, PNG, or WebP photo."
    : !size || size > maxPhotoBytes ? "Choose a nonempty photo up to 15 MB." : undefined;
  return { key, file, caption, size, type, state: error ? "invalid" : "selected", progress: 0, error };
}

async function transfer(target: Target, job: Job, signal: AbortSignal, onProgress: (progress: number) => void) {
  if (signal.aborted) throw new Error("Upload canceled.");
  const task = createUploadTask(target.uploadUrl, job.file.uri, {
    httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers: target.requiredHeaders,
  }, ({ totalBytesExpectedToSend, totalBytesSent }) => {
    const total = totalBytesExpectedToSend > 0 ? totalBytesExpectedToSend : job.size;
    if (!signal.aborted) onProgress(Math.min(100, Math.floor(totalBytesSent / total * 100)));
  });
  const cancel = () => { void task.cancelAsync().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await task.uploadAsync();
    if (!result || result.status < 200 || result.status >= 300) {
      throw new TripApiError("Could not send this photo. Try again.", result?.status ?? 0);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export function PhotoUpload({ user, tripId, name, onClose, onPublish }: {
  user: User; tripId: string; name: string; onClose: () => void; onPublish: () => void;
}) {
  const root = `/api/trips/${tripId}/photos`;
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickerOpen = useRef(false);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);

  function patch(key: string, changes: Partial<Job>) {
    setJobs(current => current.map(job => job.key === key ? { ...job, ...changes } : job));
  }

  async function pick(replace?: Job) {
    if (upload.current || pickerOpen.current) return;
    pickerOpen.current = true;
    setPicking(true);
    setNotice("");
    try {
      const remaining = maxPhotoBatch - jobs.length;
      if (!replace && remaining <= 0) return;
      const result = await launchImageLibraryAsync({
        mediaTypes: ["images"], allowsMultipleSelection: !replace,
        ...(replace ? {} : { selectionLimit: remaining }), quality: 1,
      });
      if (result.canceled) return;
      if (replace) {
        const file = result.assets[0];
        if (file) patch(replace.key, { ...photoJob(file, replace.key, replace.caption), target: undefined, staged: false });
      } else {
        setJobs(current => [...current, ...result.assets.slice(0, remaining).map(file => photoJob(file))]);
      }
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "Could not open the photo picker. Try again.");
    } finally {
      pickerOpen.current = false;
      setPicking(false);
    }
  }

  async function uploadJobs(selected: Job[]) {
    if (upload.current || pickerOpen.current || !selected.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    upload.current = controller;
    Keyboard.dismiss();
    setBusy(true);
    let published = false;
    try {
      for (const job of selected) {
        if (signal.aborted) break;
        let target = job.target;
        let staged = Boolean(job.staged);
        patch(job.key, { state: "uploading", error: undefined, progress: staged ? 100 : 0 });
        try {
          if (!staged) {
            if (!target || Date.parse(target.expiresAt) <= Date.now()) {
              target = await tripApi<Target>(user, `${root}/uploads`, {
                method: "POST", headers: { "Content-Type": "application/json" }, signal,
                body: JSON.stringify({ sizeBytes: job.size, contentType: job.type, caption: job.caption }),
              });
            }
            await transfer(target, job, signal, progress => patch(job.key, { progress }));
            staged = true;
            patch(job.key, { progress: 100, target, staged });
          }
          if (!target) throw new Error("This upload could not be located. Choose the photo again.");
          const result = await tripApi<AlbumPhoto | { status: "processing" }>(user, `${root}/${target.photoId}/finalize`, {
            method: "POST", signal,
          });
          if ("status" in result) throw new Error("This photo is still processing. Retry in a moment.");
          published = true;
          if (!signal.aborted) patch(job.key, { state: "done", progress: 100 });
        } catch (failure) {
          if (signal.aborted) break;
          const invalid = failure instanceof TripApiError && [413, 415, 422].includes(failure.status);
          if (failure instanceof TripApiError && (failure.status === 410 || failure.code === "UPLOAD_MISSING" || (!staged && failure.status === 403))) {
            target = undefined;
            staged = false;
          }
          patch(job.key, {
            state: invalid ? "invalid" : "failed", target: invalid ? undefined : target, staged: !invalid && staged,
            error: failure instanceof Error ? failure.message : "Could not upload this photo. Try again.",
          });
        }
      }
    } finally {
      if (published && !signal.aborted) onPublish();
      upload.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  function close() {
    if (!upload.current && !pickerOpen.current) onClose();
  }

  const selected = jobs.filter(job => job.state === "selected");
  const done = jobs.filter(job => job.state === "done").length;
  const blocked = busy || picking;
  return <Modal visible transparent animationType="slide" onRequestClose={close}>
    <KeyboardAvoidingView style={editorSheet.backdrop} behavior={Platform.OS === "android" ? "height" : "padding"}>
      <View style={editorSheet.panel} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={editorSheet.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.heading}>Upload photos</Text>
          <Text style={styles.body}>Shared album for {name}</Text>
          <Text style={styles.small}>JPEG, PNG, or WebP · up to 15 MB each · up to 20 photos</Text>
          <Button label="Choose photos" icon="photo-library" secondary disabled={blocked || jobs.length >= maxPhotoBatch} onPress={() => void pick()} />
          {notice ? <ErrorText>{notice}</ErrorText> : null}
          {jobs.map(job => <View key={job.key} style={styles.card}>
            <View style={styles.row}>
              <Image source={job.file.uri} cachePolicy="none" style={{ width: 52, height: 52, borderRadius: 8, backgroundColor: palette.edge }} />
              <Text numberOfLines={2} style={[styles.label, { flex: 1 }]}>{job.file.fileName || "Selected photo"}</Text>
            </View>
            <TextInput accessibilityLabel="Photo caption" placeholder="Caption (optional)" style={styles.input}
              maxLength={240} editable={!blocked && (job.state === "selected" || job.state === "invalid")}
              value={job.caption} onChangeText={caption => patch(job.key, { caption })} />
            {job.state === "uploading" && <Text style={styles.small}>{job.progress < 100 ? `Uploading ${job.progress}%` : "Publishing photo…"}</Text>}
            {job.state === "done" && <Text style={styles.small}>Uploaded</Text>}
            {job.error ? <ErrorText>{job.error}</ErrorText> : null}
            {job.state !== "done" && <View style={[styles.row, { flexWrap: "wrap" }]}>
              {job.state === "failed" && <Button label="Retry" secondary disabled={blocked} onPress={() => void uploadJobs([job])} />}
              {(job.state === "invalid" || job.state === "failed") && <Button label="Replace" secondary disabled={blocked} onPress={() => void pick(job)} />}
              <Button label="Remove" plain disabled={blocked} onPress={() => setJobs(current => current.filter(item => item.key !== job.key))} />
            </View>}
          </View>)}
        </ScrollView>
        <View style={editorSheet.actions}>
          <View style={{ flex: 1 }}><Button label={done ? "Done" : "Close"} secondary disabled={blocked} onPress={close} /></View>
          <View style={{ flex: 1 }}><Button label={busy ? "Uploading…" : `Upload${selected.length ? ` ${selected.length}` : ""}`}
            disabled={blocked || !selected.length} onPress={() => void uploadJobs(selected)} /></View>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
