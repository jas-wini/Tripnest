"use client";

import Link from "next/link";
import { useState } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import styles from "@/app/trips/trip-presentation.module.css";
import type { ExpenseLedgerKind } from "@/lib/expenses";

export function ExpenseReportDownload({ tripId, kind, returnPath, label = "Download expense report" }: {
  tripId: string;
  kind: ExpenseLedgerKind;
  returnPath: string;
  label?: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<"sign-in" | "unavailable" | "retry" | null>(null);

  async function downloadReport() {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch(`/api/trips/${tripId}/expenses/${kind}/report`, { headers: { Accept: "application/pdf" } });
      if (response.status === 401) {
        setDownloadError("sign-in");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setDownloadError("unavailable");
        return;
      }
      const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
      if (!response.ok || type !== "application/pdf") throw new Error("Expected an expense report.");
      const pdf = await response.blob();
      if (await pdf.slice(0, 5).text() !== "%PDF-") throw new Error("The expense report is invalid.");

      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = `tripnest-${kind}-expenses.pdf`;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch {
      setDownloadError("retry");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div>
      <button className={styles.headerLink} type="button" disabled={downloading} onClick={downloadReport}>
        {downloading ? "Preparing report…" : label}
      </button>
      {downloadError && <p role="alert">
        {downloadError === "sign-in" ? <>Your session expired. <Link href={signInPath(returnPath)}>Sign in</Link> and try again.</> :
          downloadError === "unavailable" ? "This report is unavailable. Refresh the page to check your access." :
            "Could not download the expense report. Try the download again."}
      </p>}
    </div>
  );
}
