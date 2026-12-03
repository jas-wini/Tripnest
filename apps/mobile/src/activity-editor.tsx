import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import type { Idea } from "../../../src/lib/ideas";
import type { ItineraryItem } from "../../../src/lib/itinerary";
import { isCalendarDate } from "../../../src/lib/trip-calendar";
import { tripApi, type Trip } from "./api";
import { pendingSubmissionKey } from "./submission-key";
import { Button, ErrorText, editorSheet as sheet, styles } from "./ui";

const fields = [
  { key: "title", label: "Activity name", limit: 120, placeholder: "Kayaking at Chapora" },
  { key: "date", label: "Date", limit: 10, placeholder: "YYYY-MM-DD" },
  { key: "time", label: "Time (optional)", limit: 5, placeholder: "HH:mm" },
  { key: "location", label: "Location (optional)", limit: 160, placeholder: "Meeting point" },
  { key: "notes", label: "Notes (optional)", limit: 2000, placeholder: "What should everyone know?" },
] as const;

export function ActivityEditor({ trip, user, item, idea, day, onCancel, onSaved }: {
  trip: Trip; user: User; item?: ItineraryItem; idea?: Pick<Idea, "id" | "title" | "location" | "notes">; day: string;
  onCancel: () => void; onSaved: (item: ItineraryItem) => void;
}) {
  const original = { title: item?.title ?? idea?.title ?? "", date: item?.date ?? day, time: item?.time ?? "",
    location: item?.location ?? idea?.location ?? "", notes: item?.notes ?? idea?.notes ?? "" };
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function save() {
    if (saving.current) return;
    setError("");
    const date = draft.date.trim();
    if (!draft.title.trim()) return setError("Enter an activity name.");
    if (!isCalendarDate(date) || date < trip.startDate || date > trip.endDate) return setError("Choose a valid date within the trip.");
    const changes = Object.fromEntries(fields.flatMap(({ key }) => {
      const value = draft[key].trim();
      if (item) return value === original[key] ? [] : [[key, value || null]];
      return value ? [[key, value]] : [];
    }));
    if (!Object.keys(changes).length) {
      onCancel();
      return;
    }

    saving.current = true;
    setBusy(true);
    try {
      const body = JSON.stringify(idea ? {
        ...changes, sourceIdeaId: idea.id,
        ...(idea.location && !draft.location.trim() ? { location: null } : {}),
        ...(idea.notes && !draft.notes.trim() ? { notes: null } : {}),
      } : changes);
      const path = `/api/trips/${trip.id}/itinerary`;
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = item ? undefined : await pendingSubmissionKey(
        `tripnest.activitySubmission.${user.uid}.${trip.id}`, body,
      );
      if (submission) headers.set("Idempotency-Key", submission.key);
      const result = await tripApi<ItineraryItem>(user, item ? `${path}/${item.id}` : path, {
        method: item ? "PATCH" : "POST", headers, body,
      });
      await submission?.clear();
      onSaved(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the activity. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const cancel = () => { if (!saving.current) onCancel(); };
  return <Modal visible transparent animationType="slide" onRequestClose={cancel}>
    <View style={sheet.backdrop}>
      <View style={sheet.panel} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={sheet.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.heading}>{item ? "Edit activity" : idea ? "Schedule idea" : "Add activity"}</Text>
          {fields.map(({ key, label, limit, placeholder }) => (
            <View key={key} style={{ gap: 5 }}>
              <Text style={styles.label}>{label}</Text>
              <TextInput accessibilityLabel={label} value={draft[key]} placeholder={placeholder} maxLength={limit}
                style={styles.input} editable={!busy} multiline={key === "notes"}
                onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} />
            </View>
          ))}
          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
        <View style={sheet.actions}>
          <View style={{ flex: 1 }}><Button label="Cancel" secondary onPress={cancel} disabled={busy} /></View>
          <View style={{ flex: 1 }}><Button label={busy ? "Saving…" : "Save activity"} onPress={() => void save()} disabled={busy} /></View>
        </View>
      </View>
    </View>
  </Modal>;
}
