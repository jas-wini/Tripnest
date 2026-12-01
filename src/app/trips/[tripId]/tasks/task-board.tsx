"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { signInPath } from "@/app/sign-in/return-path";
import type { ItineraryItem } from "@/lib/itinerary";
import { pendingSubmission } from "@/lib/pending-submission";
import type { Task } from "@/lib/tasks";
import shell from "../../trip-presentation.module.css";
import styles from "./tasks.module.css";

type View = "all" | "mine" | "todo" | "done";
type Editor = { kind: "create" } | { kind: "edit" | "complete"; task: Task };
type ItineraryOptions = { items: ItineraryItem[]; nextCursor: string | null };
type Member = { userId: string; displayName?: string };

const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function changedTaskFields(data: FormData, original: Task) {
  const changes: Record<string, string | null> = {};
  for (const field of ["title", "assigneeId", "dueDate", "itineraryItemId"] as const) {
    const value = data.get(field);
    if (typeof value !== "string") continue;
    const text = value.trim();
    if (text === (original[field] ?? "").trim()) continue;
    changes[field] = field === "title" ? text : text || null;
  }
  return changes;
}

export function TaskBoard({ tripId, uid, organizer, view, tasks, progress, mineCount, members, itinerary }: {
  tripId: string;
  uid: string;
  organizer: boolean;
  view: View;
  tasks: Task[];
  progress: { total: number; done: number };
  mineCount: number;
  members: Member[] | null;
  itinerary: ItineraryOptions | null;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const submissionKeys = useRef(new Map<string, string>());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [extraActivities, setExtraActivities] = useState<ItineraryOptions>();
  const [selectedActivityId, setSelectedActivityId] = useState("");
  const options = extraActivities ?? itinerary;
  const root = `/trips/${tripId}`;
  const path = `${root}/tasks`;
  const base = `/api${path}`;
  const task = editor && "task" in editor ? editor.task : undefined;
  const percentage = progress.total ? Math.round(progress.done / progress.total * 100) : 0;
  const filters: [View, string, number][] = [
    ["all", "All", progress.total], ["mine", "My tasks", mineCount],
    ["todo", "To do", progress.total - progress.done], ["done", "Done", progress.done],
  ];

  useEffect(() => {
    if (editor && !dialog.current?.open) dialog.current?.showModal();
  }, [editor]);

  function open(next: Editor) {
    setError("");
    setFeedback("");
    setSelectedActivityId(next.kind === "edit" ? next.task.itineraryItemId ?? "" : "");
    setEditor(next);
  }

  async function moreActivities() {
    if (!options?.nextCursor || loadingActivities) return;
    setLoadingActivities(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50", cursor: options.nextCursor });
      const response = await fetch(`/api${root}/itinerary?${params}`);
      if (!response.ok) throw new Error("Could not load more activities.");
      const { data } = await response.json();
      setExtraActivities({ items: [...options.items, ...data.items], nextCursor: data.nextCursor });
    } catch {
      setError("Could not load more activities. Try again.");
    } finally {
      setLoadingActivities(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const data = new FormData(event.currentTarget);
    const payload = editor.kind === "edit" ? changedTaskFields(data, editor.task) : Object.fromEntries(
      Array.from(data, ([field, value]) => [field, String(value).trim()])
        .filter(([field, text]) => text || field === "completionNote"),
    );
    if (editor.kind === "edit" && !Object.keys(payload).length) {
      dialog.current?.close();
      router.refresh();
      return;
    }
    if (editor.kind === "complete") payload.status = "done";
    setBusy(true);
    setError("");
    try {
      const body = JSON.stringify(payload);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = editor.kind === "create" ? await pendingSubmission("task", tripId, body, submissionKeys.current) : null;
      if (submission) headers.set("Idempotency-Key", submission.key);
      const response = await fetch(task ? `${base}/${task.id}${editor.kind === "complete" ? "/completion" : ""}` : base, {
        method: editor.kind === "create" ? "POST" : editor.kind === "edit" ? "PATCH" : "PUT",
        headers, body,
      });
      if (response.status === 401) {
        router.replace(signInPath(path));
        return;
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setError(result?.error?.message ?? "Could not save the task. Try again.");
        return;
      }
      if (typeof result?.data?.id !== "string") throw new Error("Missing saved task.");
      submission?.clear();
      dialog.current?.close();
      setFeedback(editor.kind === "complete" ? "Task marked done." : "Task saved.");
      router.refresh();
    } catch {
      setError("Could not confirm the save. Submit the same details again to retry safely.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={`${shell.panel} ${styles.summary}`}>
        <div>
          <h2>Trip checklist</h2>
          <div className={styles.progress}>
            <span>{progress.done} of {progress.total} done</span>
            <progress value={percentage} max={100} aria-label="Checklist completion" />
            <span>{percentage}%</span>
          </div>
        </div>
        {organizer && <button type="button" className={shell.action} onClick={() => open({ kind: "create" })}>+ New task</button>}
      </section>
      <nav className={styles.filters} aria-label="Task filters">
        {filters.map(([key, title, count]) => (
          <Link key={key} className={shell.headerLink} href={key === "all" ? path : `${path}?view=${key}`}
            aria-current={view === key ? "page" : undefined}>{title} ({count})</Link>
        ))}
      </nav>
      {feedback && <p role="status" className={styles.feedback}>{feedback}{view !== "all" && <> <Link href={path}>View all tasks</Link></>}</p>}
      <div className={styles.list}>
        {!tasks.length && <section className={shell.panel}><p>{progress.total ? "No tasks on this page or for this filter." : "No tasks yet."}</p></section>}
        {tasks.map(item => {
          const complete = organizer || item.assigneeId === uid;
          const done = item.status === "done";
          return <article key={item.id} className={`${shell.panel} ${styles.task}`}>
            <label className={styles.checkbox}>
              <input type="checkbox" checked={done} disabled={done || !complete}
                aria-label={done ? `${item.title} is done` : `Complete ${item.title}`}
                onChange={() => open({ kind: "complete", task: item })} />
            </label>
            <div className={styles.taskDetails}>
              <div className={styles.title}><h3>{item.title}</h3><span className={`${shell.role} ${done ? styles.done : ""}`}>{done ? "Done" : "To do"}</span></div>
              <div className={styles.metadata}>
                <span>{item.assigneeId ? item.assigneeName ?? "Tripnest traveler" : "Unassigned"}{item.assigneeId === uid ? " (you)" : ""}</span>
                {item.dueDate && <span>Due {dates.format(new Date(item.dueDate))}</span>}
                {item.activity && <Link href={`${root}/itinerary?day=${item.activity.date}`}>{item.activity.title}</Link>}
              </div>
              {done && <div className={styles.note}>
                {item.completionNote && <p>{item.completionNote}</p>}
                {item.completedAt && <small>Completed by {item.completedByName ?? "a trip member"} · {dates.format(new Date(item.completedAt))}</small>}
              </div>}
            </div>
            {(organizer || (done && complete)) && <div className={styles.actions}>
              {organizer && <button type="button" className={shell.headerLink} onClick={() => open({ kind: "edit", task: item })}>Edit task</button>}
              {done && complete && <button type="button" className={shell.headerLink} onClick={() => open({ kind: "complete", task: item })}>Edit note</button>}
            </div>}
          </article>;
        })}
      </div>

      <dialog className={styles.editor} ref={dialog} aria-labelledby="task-editor-title" onClose={() => setEditor(null)}
        onCancel={event => { if (busy) event.preventDefault(); }}>
        {editor && <form method="post" onSubmit={save} key={task?.id ?? "create"}>
          <h2 id="task-editor-title">{editor.kind === "complete" ? task?.status === "done" ? "Edit completion note" : "Complete task" : editor.kind === "edit" ? "Edit task" : "New task"}</h2>
          <fieldset disabled={busy}>
            {editor.kind === "complete" ? <>
              <p>{task?.title}</p>
              <label>Completion note (optional)<textarea name="completionNote" maxLength={2000} rows={3} defaultValue={task?.completionNote} /></label>
            </> : <>
              <label>Title<input name="title" required maxLength={120} defaultValue={task?.title} /></label>
              <label>Assignee (optional)
                <select name="assigneeId" disabled={!members} defaultValue={task?.assigneeId ?? ""}>
                  <option value="">Unassigned</option>
                  {task?.assigneeId && !members?.some(member => member.userId === task.assigneeId) &&
                    <option value={task.assigneeId}>{task.assigneeName ?? "Current assignee"}</option>}
                  {members?.map(member => <option key={member.userId} value={member.userId}>{member.displayName ?? "Tripnest traveler"}</option>)}
                </select>
              </label>
              {!members && <small>Members are temporarily unavailable.</small>}
              <label>Due date (optional)<input name="dueDate" type="date" defaultValue={task?.dueDate} /></label>
              <label>Itinerary activity (optional)
                <select name="itineraryItemId" disabled={!options} value={selectedActivityId}
                  onChange={event => setSelectedActivityId(event.target.value)}>
                  <option value="">No linked activity</option>
                  {task?.itineraryItemId && !options?.items.some(item => item.id === task.itineraryItemId) &&
                    <option value={task.itineraryItemId}>{task.activity?.title ?? "Current linked activity"}</option>}
                  {options?.items.map(item => <option key={item.id} value={item.id}>{item.title} · {dates.format(new Date(item.date))}</option>)}
                </select>
              </label>
              {!options && <small>Itinerary activities are temporarily unavailable.</small>}
              {options?.nextCursor && <button type="button" className={shell.headerLink} onClick={moreActivities} disabled={loadingActivities}>
                {loadingActivities ? "Loading…" : "Load more activities"}
              </button>}
            </>}
          </fieldset>
          {error && <p className={shell.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={shell.headerLink} disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className={shell.action} disabled={busy}>{busy ? "Saving…" : editor.kind === "complete" && task?.status !== "done" ? "Mark done" : "Save task"}</button>
          </div>
        </form>}
      </dialog>
    </>
  );
}
