import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import type { User } from "firebase/auth";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { ExpenseLedgerKind } from "../../../src/lib/expenses";
import { tripApiResponse } from "./api";
import { Button, ErrorText } from "./ui";

const cacheLifetime = 60 * 60 * 1000;

function reportDirectory() {
  const cache = new Directory(Paths.cache, "tripnest-reports");
  cache.create({ idempotent: true, intermediates: true });
  // A receiving app can read the file after the chooser closes. Keep it in private cache for that handoff.
  for (const old of cache.list()) {
    if (!(old instanceof Directory) || !/^\d+-[a-f0-9-]+$/.test(old.name)) continue;
    const created = Number(old.name.split("-")[0]);
    if (Date.now() - created > cacheLifetime) {
      try { old.delete(); } catch { /* Cache cleanup does not block new reports. */ }
    }
  }
  const directory = new Directory(cache, `${Date.now()}-${randomUUID()}`);
  directory.create();
  return directory;
}

const ReportShare = createContext<{ pending: boolean; claim: () => boolean; release: () => void } | null>(null);

export function ReportShareProvider({ children }: { children: ReactNode }) {
  const claimed = useRef(false);
  const [pending, setPending] = useState(false);

  function claim() {
    if (claimed.current) return false;
    claimed.current = true;
    setPending(true);
    return true;
  }

  function release() {
    claimed.current = false;
    setPending(false);
  }

  return <ReportShare.Provider value={{ pending, claim, release }}>{children}</ReportShare.Provider>;
}

export function ExpenseReportButton({ user, tripId, kind }: { user: User; tripId: string; kind: ExpenseLedgerKind }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const share = useContext(ReportShare);
  useFocusEffect(useCallback(() => () => {
    request.current?.abort();
    request.current = null;
  }, [user.uid, tripId, kind]));

  async function download() {
    if (request.current || !share?.claim()) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    let directory: Directory | undefined;
    let shared = false;
    try {
      if (!await isAvailableAsync()) throw new Error("PDF sharing is unavailable on this device.");
      const response = await tripApiResponse(user, `/api/trips/${encodeURIComponent(tripId)}/expenses/${kind}/report`, {
        headers: { Accept: "application/pdf" }, signal: controller.signal,
      });
      const bytes = new Uint8Array(await response.arrayBuffer());
      const pdfType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (pdfType !== "application/pdf" || String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") {
        throw new Error("The server did not return a valid PDF. Try again.");
      }
      if (controller.signal.aborted) return;
      directory = reportDirectory();
      const file = new File(directory, `tripnest-${kind}-expenses.pdf`);
      file.create();
      file.write(bytes);
      await shareAsync(file.uri, { dialogTitle: "Save or share expense report", mimeType: "application/pdf" });
      shared = true;
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not download the report. Try again.");
    } finally {
      if (directory && !shared) {
        try { directory.delete(); } catch { /* Android can reclaim temporary cache files. */ }
      }
      if (request.current === controller) request.current = null;
      if (!request.current) setBusy(false);
      share.release();
    }
  }

  return <View style={{ gap: 6 }}>
    <Button label={busy ? "Preparing PDF…" : error ? "Retry download" : "Download report"}
      icon="picture-as-pdf" secondary disabled={busy || share?.pending} onPress={() => void download()} />
    {error ? <ErrorText>{error}</ErrorText> : null}
  </View>;
}
