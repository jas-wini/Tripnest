import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { User } from "firebase/auth";
import { tripCovers } from "../../../src/lib/trip-cover";
import { tripApi, type Trip } from "./api";
import { Button, ErrorText, Icon, palette, styles } from "./ui";

const fields = [
  { key: "name", label: "Trip name", limit: 100 },
  { key: "destination", label: "Destination", limit: 150 },
  { key: "startDate", label: "Start date (YYYY-MM-DD)", limit: 10 },
  { key: "endDate", label: "End date (YYYY-MM-DD)", limit: 10 },
] as const;

type BuiltInCover = keyof typeof tripCovers;
type Cover = NonNullable<Trip["cover"]> | null;
type CloseAction = "archive" | "delete";

export function TripSettings({ trip, user, onSaved, onClosed }: {
  trip: Trip; user: User; onSaved: (value: Trip) => void; onClosed: () => void;
}) {
  const { name, destination, startDate, endDate } = trip;
  const [draft, setDraft] = useState({ name, destination, startDate, endDate });
  const [original, setOriginal] = useState(draft);
  const [originalCover, setOriginalCover] = useState<Cover>(trip.cover ?? null);
  const [cover, setCover] = useState<Cover>(originalCover);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/api/trips/${encodeURIComponent(trip.id)}`;

  function startEditing() {
    const details = { name, destination, startDate, endDate };
    setDraft(details);
    setOriginal(details);
    setOriginalCover(trip.cover ?? null);
    setCover(trip.cover ?? null);
    setError("");
    setEditing(true);
  }

  async function save() {
    if (busy) return;
    const changes: Record<string, string | null> = Object.fromEntries(fields.flatMap(({ key }) =>
      draft[key].trim() === original[key] ? [] : [[key, draft[key].trim()]]
    ));
    if (cover !== "upload" && cover !== originalCover) changes.cover = cover;
    if (!Object.keys(changes).length) {
      setEditing(false);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const updated = await tripApi<Trip>(user, path, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes),
      });
      setEditing(false);
      onSaved(updated);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save changes. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function close(action: CloseAction) {
    setError("");
    setBusy(true);
    try {
      await tripApi<void>(user, path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      onClosed();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not confirm the change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function confirm(action: CloseAction) {
    const label = action === "archive" ? "Archive trip" : "Delete trip";
    const message = action === "archive"
      ? "This removes the trip from everyone’s My Trips and revokes its invite. Members can still access their personal expenses."
      : "Only solo trips with no expenses can be deleted. Uploaded photos will also be deleted.";
    Alert.alert(label, message, [
      { text: "Cancel", style: "cancel" },
      { text: label, style: "destructive", onPress: () => void close(action) },
    ]);
  }

  function cancelEditing() {
    if (busy) return;
    setEditing(false);
    setError("");
  }

  function input(field: typeof fields[number]) {
    const { key, label, limit } = field;
    return <View key={key} style={{ gap: 5, flex: 1 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} accessibilityLabel={label} editable={!busy} maxLength={limit}
        value={draft[key]} onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} />
    </View>;
  }

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Trip settings</Text>
    <Button label="Edit trip details" icon="edit" onPress={startEditing} disabled={busy} secondary />
    <Button label="Archive trip" onPress={() => confirm("archive")} disabled={busy} secondary />
    <Button label="Delete trip" onPress={() => confirm("delete")} disabled={busy} secondary />
    {!editing && error ? <ErrorText>{error}</ErrorText> : null}
    <Modal visible={editing} animationType="slide" transparent onRequestClose={cancelEditing}>
      <View style={sheet.backdrop}>
        <View style={sheet.panel} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={sheet.content}>
            <View style={styles.row}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{ disabled: busy }}
                disabled={busy} onPress={cancelEditing} style={[styles.topBack, busy && styles.disabled]}>
                <Icon name="arrow-back" />
              </Pressable>
              <Text accessibilityRole="header" style={styles.heading}>Edit trip details</Text>
            </View>
            {input(fields[0])}
            {input(fields[1])}
            <View style={[styles.row, { alignItems: "flex-start", gap: 12 }]}>
              {input(fields[2])}
              {input(fields[3])}
            </View>
            <Text style={styles.label}>Trip cover</Text>
            {originalCover === "upload" && <Button label="Keep uploaded photo" onPress={() => setCover("upload")} disabled={busy} selected={cover === "upload"} secondary />}
            <Button label="Automatic" onPress={() => setCover(null)} disabled={busy} selected={cover === null} secondary />
            {(Object.keys(tripCovers) as BuiltInCover[]).map(key =>
              <Button key={key} label={tripCovers[key].label} onPress={() => setCover(key)} disabled={busy} selected={cover === key} secondary />
            )}
            {error ? <ErrorText>{error}</ErrorText> : null}
          </ScrollView>
          <View style={sheet.actions}>
            <View style={{ flex: 1 }}><Button label="Cancel" onPress={cancelEditing} disabled={busy} secondary /></View>
            <View style={{ flex: 1 }}><Button label={busy ? "Saving…" : "Save changes"} onPress={() => void save()} disabled={busy} /></View>
          </View>
        </View>
      </View>
    </Modal>
  </View>;
}

const sheet = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#31132870" },
  panel: { maxHeight: "88%", backgroundColor: palette.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 20, gap: 13 },
  actions: { flexDirection: "row", gap: 10, padding: 20, borderTopWidth: 1, borderTopColor: palette.edge },
});
