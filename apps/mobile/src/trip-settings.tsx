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
  const [menuOpen, setMenuOpen] = useState(false);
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
    setMenuOpen(false);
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
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await tripApi<void>(user, path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      onClosed();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not confirm the change. Try again.");
      setMenuOpen(true);
    } finally {
      setBusy(false);
    }
  }

  function confirm(action: CloseAction) {
    setMenuOpen(false);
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

  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Trip settings"
      accessibilityState={{ disabled: busy, expanded: menuOpen }} disabled={busy}
      onPress={() => { setError(""); setMenuOpen(true); }}
      style={({ pressed }) => [sheet.settingsButton, (busy || pressed) && styles.disabled]}>
      <Icon name="settings" />
    </Pressable>
    <Modal visible={menuOpen || editing} animationType="slide" transparent
      onRequestClose={editing ? cancelEditing : () => setMenuOpen(false)}>
      <View style={sheet.backdrop}>
        {menuOpen && <Pressable
          style={StyleSheet.absoluteFill}
          accessible={false}
          onPress={() => setMenuOpen(false)}
        />}
        <View style={sheet.panel} accessibilityViewIsModal>
          {menuOpen && <ScrollView contentContainerStyle={sheet.menu}>
            <View style={styles.row}>
              <Text accessibilityRole="header" style={[styles.heading, styles.rowContent]}>Trip settings</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close trip settings" onPress={() => setMenuOpen(false)}
                style={sheet.menuClose}><Icon name="close" /></Pressable>
            </View>
            {error ? <View style={{ paddingVertical: 8 }}><ErrorText>{error}</ErrorText></View> : null}
            <Pressable accessibilityRole="button" onPress={startEditing} style={[styles.row, sheet.menuAction]}>
              <Icon name="edit" />
              <Text style={[styles.label, styles.rowContent]}>Edit trip details</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => confirm("archive")} style={[styles.row, sheet.menuAction]}>
              <Icon name="archive" />
              <Text style={[styles.label, styles.rowContent]}>Archive trip</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => confirm("delete")} style={[styles.row, sheet.menuAction]}>
              <Icon name="delete-outline" color={palette.red} />
              <Text style={[styles.label, styles.rowContent, { color: palette.red }]}>Delete trip</Text>
            </Pressable>
          </ScrollView>}
          {editing && <>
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
          </>}
        </View>
      </View>
    </Modal>
  </>;
}

const sheet = StyleSheet.create({
  settingsButton: {
    width: 44, height: 44, borderRadius: 22, flexShrink: 0,
    alignItems: "center", justifyContent: "center", backgroundColor: palette.pink,
  },
  menu: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 },
  menuClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  menuAction: { minHeight: 48, paddingVertical: 8, borderTopWidth: 1, borderTopColor: palette.edge },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#31132870" },
  panel: { maxHeight: "88%", backgroundColor: palette.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 20, gap: 13 },
  actions: { flexDirection: "row", gap: 10, padding: 20, borderTopWidth: 1, borderTopColor: palette.edge },
});
