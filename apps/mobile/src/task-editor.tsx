import type { User } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import type { ItineraryItem } from "../../../src/lib/itinerary";
import type { Task } from "../../../src/lib/tasks";
import { isCalendarDate } from "../../../src/lib/trip-calendar";
import { tripApi, type Trip } from "./api";
import { pendingSubmissionKey } from "./submission-key";
import { Button, ErrorText, editorSheet, styles } from "./ui";

type Option = { id: string; label: string };
type Options = { items: Option[]; nextCursor: string | null };
type RosterMember = { userId: string; displayName?: string };
export type TaskEdit = { kind: "create" } | { kind: "edit" | "complete"; task: Task };

function Picker({ label, empty, value, initial, onChange, load, disabled }: {
  label: string; empty: string; value: string; initial?: Option; onChange: (id: string) => void;
  load: (signal: AbortSignal, cursor?: string) => Promise<Options>; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function fetchOptions(cursor?: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    try {
      const result = await load(controller.signal, cursor);
      if (!controller.signal.aborted) setOptions(previous => ({
        items: cursor ? [...(previous?.items ?? []), ...result.items] : result.items,
        nextCursor: result.nextCursor,
      }));
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load choices.");
    } finally {
      request.current = null;
    }
  }

  const selected = options?.items.find(option => option.id === value)
    ?? (initial?.id === value ? initial : undefined);
  return <View style={{ gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    <Button label={selected?.label ?? empty} secondary disabled={disabled} onPress={() => {
      setOpen(!open);
      if (!open && !options && !error) void fetchOptions();
    }} />
    {open && <View style={{ paddingLeft: 8, gap: 6 }}>
      <Button label={empty} secondary disabled={disabled} onPress={() => { onChange(""); setOpen(false); }} />
      {options?.items.map(option => <Button key={option.id} label={option.label} secondary selected={option.id === value}
        disabled={disabled} onPress={() => { onChange(option.id); setOpen(false); }} />)}
      {options?.nextCursor && <Button label="More choices" secondary disabled={disabled}
        onPress={() => void fetchOptions(options.nextCursor ?? undefined)} />}
      {error && <><ErrorText>{error}</ErrorText><Button label="Retry choices" secondary disabled={disabled}
        onPress={() => void fetchOptions(options?.nextCursor ?? undefined)} /></>}
      {!options && !error && <Text style={styles.small}>Loading choices…</Text>}
    </View>}
  </View>;
}

export function TaskEditor({ trip, user, edit, onCancel, onSaved }: {
  trip: Trip; user: User; edit: TaskEdit; onCancel: () => void; onSaved: (task: Task) => void;
}) {
  const task = "task" in edit ? edit.task : undefined;
  const original = { title: task?.title ?? "", assigneeId: task?.assigneeId ?? "",
    dueDate: task?.dueDate ?? "", itineraryItemId: task?.itineraryItemId ?? "" };
  const [draft, setDraft] = useState(original);
  const [note, setNote] = useState(task?.completionNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const root = `/api/trips/${trip.id}`;
  const completing = edit.kind === "complete";

  async function save() {
    if (saving.current) return;
    setError("");
    const values = { ...draft, title: draft.title.trim(), dueDate: draft.dueDate.trim() };
    if (!completing && !values.title) return setError("Enter a task title.");
    if (!completing && values.dueDate && !isCalendarDate(values.dueDate)) return setError("Enter a valid due date.");
    const fields = Object.keys(values) as (keyof typeof values)[];
    const changes = Object.fromEntries(fields.flatMap(key => {
      if (edit.kind === "edit") return values[key] === original[key] ? [] : [[key, values[key] || null]];
      return values[key] ? [[key, values[key]]] : [];
    }));
    if (edit.kind === "edit" && !Object.keys(changes).length) return onCancel();

    saving.current = true;
    setBusy(true);
    try {
      const completionNote = note.trim();
      const body = JSON.stringify(completing ? {
        status: "done",
        ...(completionNote !== (task?.completionNote ?? "") ? { completionNote } : {}),
      } : changes);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = edit.kind === "create" ? await pendingSubmissionKey(`tripnest.taskSubmission.${user.uid}.${trip.id}`, body) : undefined;
      if (submission) headers.set("Idempotency-Key", submission.key);
      const path = task ? `${root}/tasks/${task.id}${completing ? "/completion" : ""}` : `${root}/tasks`;
      const result = await tripApi<Task>(user, path, {
        method: edit.kind === "create" ? "POST" : completing ? "PUT" : "PATCH", body, headers,
      });
      await submission?.clear();
      onSaved(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the task. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function loadOptions(kind: "members" | "itinerary", signal: AbortSignal, cursor?: string): Promise<Options> {
    const query = new URLSearchParams({ limit: "20" });
    if (cursor) query.set("cursor", cursor);
    const path = `${root}/${kind}?${query}`;
    if (kind === "members") {
      const page = await tripApi<{ items: RosterMember[]; nextCursor: string | null }>(user, path, { signal });
      return { ...page, items: page.items.map(member => ({
        id: member.userId, label: member.userId === user.uid ? `${member.displayName || "Tripnest traveler"} (you)` : member.displayName || "Tripnest traveler",
      })) };
    }
    const page = await tripApi<{ items: ItineraryItem[]; nextCursor: string | null }>(user, path, { signal });
    return { ...page, items: page.items.map(activity => ({ id: activity.id, label: `${activity.title} · ${activity.date}` })) };
  }

  const cancel = () => { if (!saving.current) onCancel(); };
  const title = edit.kind === "create" ? "New task" : edit.kind === "edit" ? "Edit task" : task?.status === "done" ? "Edit completion note" : "Mark task done";
  return <Modal visible transparent animationType="slide" onRequestClose={cancel}>
    <View style={editorSheet.backdrop}><View style={editorSheet.panel} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={editorSheet.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
        {completing ? <>
          <Text style={styles.body}>{task?.title}</Text>
          <Text style={styles.label}>Completion note (optional)</Text>
          <TextInput style={styles.input} accessibilityLabel="Completion note" multiline maxLength={2000}
            editable={!busy} value={note} onChangeText={setNote} />
        </> : <>
          <Text style={styles.label}>Task title</Text>
          <TextInput style={styles.input} accessibilityLabel="Task title" maxLength={120}
            editable={!busy} value={draft.title} onChangeText={title => setDraft(current => ({ ...current, title }))} />
          <Picker label="Assignee" empty="Unassigned" value={draft.assigneeId} disabled={busy}
            initial={task?.assigneeId ? { id: task.assigneeId, label: task.assigneeName || "Current assignee" } : undefined}
            load={(signal, cursor) => loadOptions("members", signal, cursor)}
            onChange={assigneeId => setDraft(current => ({ ...current, assigneeId }))} />
          <Text style={styles.label}>Due date (optional)</Text>
          <TextInput style={styles.input} accessibilityLabel="Due date" placeholder="YYYY-MM-DD" maxLength={10}
            editable={!busy} value={draft.dueDate} onChangeText={dueDate => setDraft(current => ({ ...current, dueDate }))} />
          <Picker label="Linked activity" empty="No linked activity" value={draft.itineraryItemId} disabled={busy}
            initial={task?.itineraryItemId ? { id: task.itineraryItemId, label: task.activity?.title || "Current activity" } : undefined}
            load={(signal, cursor) => loadOptions("itinerary", signal, cursor)}
            onChange={itineraryItemId => setDraft(current => ({ ...current, itineraryItemId }))} />
        </>}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ScrollView>
      <View style={editorSheet.actions}>
        <View style={{ flex: 1 }}><Button label="Cancel" secondary disabled={busy} onPress={cancel} /></View>
        <View style={{ flex: 1 }}><Button label={busy ? "Saving…" : completing && task?.status !== "done" ? "Mark done" : "Save task"} disabled={busy} onPress={() => void save()} /></View>
      </View>
    </View></View>
  </Modal>;
}
