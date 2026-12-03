import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { ItineraryItem } from "../../../src/lib/itinerary";
import { isCalendarDate } from "../../../src/lib/trip-calendar";
import { tripSubmissionKeyPattern } from "../../../src/lib/trip-input";
import { tripApi, type Trip } from "./api";
import { Button, ErrorText, palette, styles } from "./ui";

const fields = [
  { key: "title", label: "Activity name", limit: 120, placeholder: "Kayaking at Chapora" },
  { key: "date", label: "Date", limit: 10, placeholder: "YYYY-MM-DD" },
  { key: "time", label: "Time (optional)", limit: 5, placeholder: "HH:mm" },
  { key: "location", label: "Location (optional)", limit: 160, placeholder: "Meeting point" },
  { key: "notes", label: "Notes (optional)", limit: 2000, placeholder: "What should everyone know?" },
] as const;

export function ActivityEditor({ trip, user, item, day, onCancel, onSaved }: {
  trip: Trip; user: User; item?: ItineraryItem; day: string;
  onCancel: () => void; onSaved: (item: ItineraryItem) => void;
}) {
  const original = { title: item?.title ?? "", date: item?.date ?? day, time: item?.time ?? "",
    location: item?.location ?? "", notes: item?.notes ?? "" };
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
      const body = JSON.stringify(changes);
      const path = `/api/trips/${trip.id}/itinerary`;
      const headers = new Headers({ "Content-Type": "application/json" });
      let storageKey: string | undefined;
      if (!item) {
        const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, body);
        storageKey = `tripnest.activitySubmission.${user.uid}.${trip.id}.${digest}`;
        const previous = await AsyncStorage.getItem(storageKey);
        const key = previous && tripSubmissionKeyPattern.test(previous) ? previous : randomUUID();
        if (key !== previous) await AsyncStorage.setItem(storageKey, key);
        headers.set("Idempotency-Key", key);
      }
      const result = await tripApi<ItineraryItem>(user, item ? `${path}/${item.id}` : path, {
        method: item ? "PATCH" : "POST", headers, body,
      });
      if (storageKey) await AsyncStorage.removeItem(storageKey).catch(() => {});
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
          <Text accessibilityRole="header" style={styles.heading}>{item ? "Edit activity" : "Add activity"}</Text>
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

const sheet = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#31132870" },
  panel: { maxHeight: "88%", backgroundColor: palette.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 20, gap: 13 },
  actions: { flexDirection: "row", gap: 10, padding: 20, borderTopWidth: 1, borderTopColor: palette.edge },
});
