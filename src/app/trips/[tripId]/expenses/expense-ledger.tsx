"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import { expenseCategories, type ExpenseCategory, type ExpenseLedgerKind, type GroupPayer, type Expense } from "@/lib/expenses";
import type { ItineraryItem } from "@/lib/itinerary";
import { currencyDigits, decimalToMinor, minorAmount, minorToDecimal } from "@/lib/money";
import { pendingSubmission } from "@/lib/pending-submission";
import type { listExpenses } from "@/server/expenses";
import shell from "../../trip-presentation.module.css";
import styles from "./expenses.module.css";

type Ledger = Awaited<ReturnType<typeof listExpenses>>;
type Options = { items: ItineraryItem[]; nextCursor: string | null };
type Editor = { kind: "add" } | { kind: "edit" | "delete"; expense: Expense };

const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const categories = Object.entries(expenseCategories) as [ExpenseCategory, string][];
const colors = ["#49283e", "#9e6164", "#b86e48", "#59726a", "#75699f", "#937644"];

export function ExpenseLedger({ kind, title, viewerId, payers, path, ledger, itinerary, category, focusedExpense, today }: {
  kind: ExpenseLedgerKind;
  title: string;
  viewerId?: string;
  payers: GroupPayer[] | null;
  path: string;
  ledger: Ledger;
  itinerary: Options | null;
  category?: ExpenseCategory;
  focusedExpense: boolean;
  today: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const keys = useRef(new Map<string, string>());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [selectedActivity, setSelectedActivity] = useState("");
  const [extraOptions, setExtraOptions] = useState<Options>();
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<"sign-in" | "unavailable" | "retry" | null>(null);
  const [feedback, setFeedback] = useState<"deleted" | { id: string } | null>(null);
  const options = extraOptions ?? itinerary;
  const expense = editor && "expense" in editor ? editor.expense : undefined;
  const { trip, summary, count } = ledger;
  const group = kind === "group";
  const canChangeAll = trip.active && (!group || trip.role === "organizer");
  const api = `/api/trips/${trip.id}/expenses/${kind}`;
  const totalMinor = BigInt(summary.totalMinor);
  const breakdown = categories.map(([key, label], index) => {
    const entry = summary.byCategory.find(row => row.category === key);
    const amount = entry?.totalMinor ?? "0";
    const percent = totalMinor > BigInt(0) ? Number(BigInt(amount) * BigInt(10_000) / totalMinor) / 100 : 0;
    return { key, label, amount, percent, count: entry?.count ?? 0, color: colors[index] };
  });

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal();
  }, [editor]);

  function open(next: Editor) {
    setError("");
    setFeedback(null);
    setSelectedActivity("expense" in next ? next.expense.itineraryItemId ?? "" : "");
    setEditor(next);
  }

  async function downloadReport() {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch(`${api}/report`, { headers: { Accept: "application/pdf" } });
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

  async function moreActivities() {
    if (!options?.nextCursor || loadingActivities) return;
    setLoadingActivities(true);
    setError("");
    try {
      const query = new URLSearchParams({ limit: "50", cursor: options.nextCursor });
      const response = await fetch(`/api/trips/${trip.id}/itinerary?${query}`);
      if (!response.ok) throw new Error("Could not load more activities.");
      const { data } = await response.json();
      setExtraOptions({ items: [...options.items, ...data.items], nextCursor: data.nextCursor });
    } catch {
      setError("Could not load more activities. Try again.");
    } finally {
      setLoadingActivities(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setError("");
    const payload: Record<string, string | null> = {};
    if (editor.kind !== "delete") {
      const data = new FormData(event.currentTarget);
      const amount = decimalToMinor(String(data.get("amount") ?? "").trim(), trip.currency);
      if (amount === null || amount === "0") {
        setError(`Enter a positive amount in ${trip.currency} with up to ${currencyDigits(trip.currency)} decimal places.`);
        return;
      }
      const original = editor.kind === "edit" ? editor.expense : undefined;
      const values = {
        ...(data.has("payerId") ? { payerId: String(data.get("payerId")) } : {}),
        description: String(data.get("description") ?? "").trim(),
        amountMinor: amount, category: String(data.get("category") ?? ""), paymentDate: String(data.get("paymentDate") ?? ""),
        ...(data.has("itineraryItemId") ? { itineraryItemId: String(data.get("itineraryItemId") ?? "") } : {}),
      };
      for (const field of ["description", "amountMinor", "category", "paymentDate", "itineraryItemId", "payerId"] as const) {
        const value = values[field];
        if (value === undefined || (original && value === (original[field] ?? ""))) continue;
        if (field !== "itineraryItemId" || value || original) payload[field] = value || null;
      }
      if (original && !Object.keys(payload).length) {
        dialog.current?.close();
        router.refresh();
        return;
      }
    }

    setBusy(true);
    try {
      const body = JSON.stringify(payload);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = editor.kind === "add" ? await pendingSubmission(
        group ? "groupExpense" : "personalExpense", group ? `${trip.id}:${viewerId}` : trip.id, body, keys.current,
      ) : null;
      if (submission) headers.set("Idempotency-Key", submission.key);
      const response = await fetch(expense ? `${api}/${expense.id}` : api, {
        method: editor.kind === "add" ? "POST" : editor.kind === "edit" ? "PATCH" : "DELETE",
        ...(editor.kind === "delete" ? {} : { headers, body }),
      });
      if (response.status === 401) {
        router.replace(signInPath(path + (focusedExpense && expense ? `?expense=${expense.id}` : "")));
        return;
      }
      const data = editor.kind === "delete" && response.ok ? null : await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error?.message ?? "Could not save the expense. Try again.");
        return;
      }
      if (editor.kind !== "delete" && (typeof data?.data?.id !== "string" || !/^[0-9a-f]{24}$/i.test(data.data.id))) throw new Error("Missing saved expense.");
      submission?.clear();
      dialog.current?.close();
      setFeedback(editor.kind === "delete" ? "deleted" : { id: data.data.id });
      router.refresh();
    } catch {
      setError(editor.kind === "add"
        ? "Could not confirm the save. Submit the same details again to retry safely."
        : "Could not confirm the change. Refresh the ledger before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.heading}>
        <h2>{title}</h2>
        <div className={styles.actions}>
          <button className={shell.headerLink} type="button" disabled={downloading} onClick={downloadReport}>
            {downloading ? "Preparing report…" : "Download expense report"}
          </button>
          {trip.active && <button className={shell.action} type="button" disabled={group && !payers?.length} onClick={() => open({ kind: "add" })}>{group ? "+ Add group expense" : "+ Add expense"}</button>}
        </div>
      </div>
      {downloadError && <p className={styles.feedback} role="alert">
        {downloadError === "sign-in" ? <>Your session expired. <Link href={signInPath(
          focusedExpense && ledger.items[0] ? `${path}?expense=${ledger.items[0].id}` : path,
        )}>Sign in</Link> and try the download again.</> :
          downloadError === "unavailable" ? "This report is unavailable. Refresh the ledger to check your access." :
            "Could not download the expense report. Select Download expense report to try again."}
      </p>}
      <div className={styles.privacy}>
        <p>{group ? <strong>All current trip members can see group expenses.</strong> : <><strong>Only you can see your personal expenses.</strong> The organizer can only see their own ledger.</>}</p>
        {group && !payers?.length && <p role="status">The payer list is temporarily unavailable. Refresh to try again.</p>}
        {!trip.active && <p>You can still view your past expenses for this trip.</p>}
      </div>
      <section className={`${shell.panel} ${styles.summary}`} aria-labelledby="personal-total">
        <div className={styles.heading}>
          <h2 id="personal-total">{group ? "Group total spent" : "Total personal expenses"}</h2>
          <div><strong className={styles.total}>{minorAmount(summary.totalMinor, trip.currency)}</strong><p>{count} {count === 1 ? "expense" : "expenses"} recorded</p></div>
        </div>
        {count > 0 && <div className={styles.bar} aria-hidden="true">
          {breakdown.filter(row => row.percent > 0).map(({ key, percent, color }) => <span key={key} style={{ flexBasis: `${percent}%`, background: color }} />)}
        </div>}
        <h3>By category</h3>
        <ul className={styles.categories}>
          {breakdown.map(row => <li key={row.key}>
            <span><i style={{ background: row.color }} />{row.label}</span>
            <strong>{minorAmount(row.amount, trip.currency)}</strong>
          </li>)}
        </ul>
      </section>
      <section aria-labelledby="expense-ledger-title">
        <h2 id="expense-ledger-title">{focusedExpense ? "Expense details" : group ? "Group ledger" : "Expense ledger"}</h2>
        <nav className={styles.filters} aria-label="Expense categories">
          <Link className={shell.headerLink} href={path} aria-current={!focusedExpense && !category ? "page" : undefined}>{focusedExpense ? "Back to all expenses" : `All (${count})`}</Link>
          {!focusedExpense && breakdown.filter(row => row.count || row.key === category).map(row => (
            <Link key={row.key} className={shell.headerLink} href={`${path}?category=${row.key}`}
              aria-current={category === row.key ? "page" : undefined}>{row.label} ({row.count})</Link>
          ))}
        </nav>
        {feedback && <p className={styles.feedback} role="status">{feedback === "deleted" ? "Expense deleted." : <>Expense saved. <Link href={`${path}?expense=${feedback.id}`}>View saved expense</Link></>}</p>}
        <div className={styles.rows}>
          {!ledger.items.length && <div className={shell.panel}><p>{focusedExpense ? "This expense is unavailable." : count ? "No expenses on this page or for this category." : group ? "No group expenses yet." : "No personal expenses yet."}</p></div>}
          {ledger.items.map(item => (
            <article className={`${shell.panel} ${styles.row} ${group ? styles.groupRow : ""}`} key={item.id}>
              <div>
                <time dateTime={item.paymentDate}>{dates.format(new Date(item.paymentDate))}</time>
                <h3>{item.description}</h3>
                <div className={styles.rowMeta}><span className={shell.role}>{expenseCategories[item.category]}</span>
                  {item.activity && <Link href={`/trips/${trip.id}/itinerary?day=${item.activity.date}`}>{item.activity.title}</Link>}
                </div>
              </div>
              {group && <p className={styles.payer}>Paid by <strong>{item.payerDisplayName}{item.payerId === viewerId && " (you)"}</strong></p>}
              <div className={styles.rowAside}>
                <strong>{minorAmount(item.amountMinor, trip.currency)}</strong>
                {(canChangeAll || (group && item.createdBy === viewerId)) ? <div className={styles.actions}>
                  <button type="button" className={shell.headerLink} onClick={() => open({ kind: "edit", expense: item })} aria-label={`Edit ${item.description}`}>Edit</button>
                  <button type="button" className={shell.headerLink} onClick={() => open({ kind: "delete", expense: item })} aria-label={`Delete ${item.description}`}>Delete</button>
                </div> : group && <span className={styles.payer}>View only</span>}
              </div>
            </article>
          ))}
        </div>
      </section>
      {trip.active && <dialog className={styles.editor} ref={dialog} aria-labelledby="expense-editor-title"
        onClose={() => setEditor(null)} onCancel={event => { if (busy) event.preventDefault(); }}>
        {editor && <form method="post" onSubmit={save} key={expense?.id ?? "new"}>
          <h2 id="expense-editor-title">{editor.kind === "delete" ? "Delete expense?" : editor.kind === "edit" ? `Edit ${kind} expense` : `Add ${kind} expense`}</h2>
          {editor.kind === "delete" ? <p>Delete <strong>{expense?.description}</strong> from {group ? "the group ledger" : "your ledger"}?</p> : (
            <fieldset disabled={busy}>
              <label>Description<input name="description" maxLength={160} required defaultValue={expense?.description} /></label>
              <label>Amount ({trip.currency})<input name="amount" inputMode="decimal" maxLength={24} required
                defaultValue={expense ? minorToDecimal(expense.amountMinor, trip.currency) : ""} /></label>
              <label>Category<select name="category" required defaultValue={expense?.category ?? category ?? ""}>
                <option value="">Choose a category</option>
                {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label>Payment date<input type="date" name="paymentDate" required defaultValue={expense?.paymentDate ?? today} /></label>
              {group && <label>Paid by
                <select name="payerId" required disabled={!payers?.length} defaultValue={expense?.payerId ?? viewerId}>
                  {expense?.payerId && !payers?.some(payer => payer.id === expense.payerId) &&
                    <option value={expense.payerId}>{expense.payerDisplayName}</option>}
                  {payers?.map(payer => <option key={payer.id} value={payer.id}>{payer.label}</option>)}
                </select>
              </label>}
              <label>Itinerary activity (optional)
                <select name="itineraryItemId" value={selectedActivity} disabled={!options} onChange={event => setSelectedActivity(event.target.value)}>
                  <option value="">No linked activity</option>
                  {selectedActivity && !options?.items.some(item => item.id === selectedActivity) &&
                    <option value={selectedActivity}>{expense?.activity?.title ?? "Current linked activity"}</option>}
                  {options?.items.map(item => <option key={item.id} value={item.id}>{item.title} · {dates.format(new Date(item.date))}</option>)}
                </select>
              </label>
              {!options && <small>Itinerary activities are temporarily unavailable.</small>}
              {options?.nextCursor && <button className={shell.headerLink} type="button" disabled={loadingActivities} onClick={moreActivities}>
                {loadingActivities ? "Loading…" : "Load more activities"}
              </button>}
              <p>{group ? "All current trip members will see this entry." : "Only you can see this expense."}</p>
            </fieldset>
          )}
          {error && <p className={shell.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={shell.headerLink} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className={shell.action} disabled={busy}>{busy ? "Saving…" : editor.kind === "delete" ? "Delete expense" : "Save expense"}</button>
          </div>
        </form>}
      </dialog>}
    </>
  );
}
