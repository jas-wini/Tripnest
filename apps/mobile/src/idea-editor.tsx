import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import { decimalToMinor } from "../../../src/lib/money";
import { tripApi, type Trip } from "./api";
import { pendingSubmissionKey } from "./submission-key";
import { Button, ErrorText, editorSheet, styles } from "./ui";

const fields = [
  { key: "title", label: "Idea title", limit: 120 },
  { key: "location", label: "Location (optional)", limit: 160 },
  { key: "notes", label: "Notes (optional)", limit: 2000 },
  { key: "cost", label: "Estimated cost", limit: 23 },
  { key: "bookingUrl", label: "Booking link (optional)", limit: 2048 },
] as const;

export function IdeaEditor({ user, trip, onCancel, onSaved }: {
  user: User; trip: Trip; onCancel: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState({ title: "", location: "", notes: "", cost: "", bookingUrl: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  async function save() {
    if (saving.current) return;
    setError("");
    const { title, location, notes, cost, bookingUrl } = Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [key, value.trim()]),
    );
    if (!title) return setError("Enter an idea title.");
    const estimatedCostMinor = cost ? decimalToMinor(cost, trip.currency) : undefined;
    if (estimatedCostMinor === null) return setError(`Enter a valid estimated cost in ${trip.currency}.`);
    let url: URL | undefined;
    if (bookingUrl) {
      try {
        url = new URL(bookingUrl);
        if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) throw new Error();
      } catch {
        setError("Enter a valid HTTP or HTTPS booking link.");
        return;
      }
    }
    saving.current = true;
    setBusy(true);
    try {
      const body = JSON.stringify({
        title, ...(location ? { location } : {}), ...(notes ? { notes } : {}),
        ...(estimatedCostMinor !== undefined ? { estimatedCostMinor } : {}), ...(url ? { bookingUrl: url.href } : {}),
      });
      const submission = await pendingSubmissionKey(`tripnest.ideaSubmission.${user.uid}.${trip.id}`, body);
      await tripApi(user, `/api/trips/${trip.id}/ideas`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": submission.key }, body,
      });
      await submission.clear();
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not post the idea. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const cancel = () => { if (!saving.current) onCancel(); };
  return <Modal visible transparent animationType="slide" onRequestClose={cancel}>
    <View style={editorSheet.backdrop}>
      <View style={editorSheet.panel} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={editorSheet.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.heading}>Suggest an idea</Text>
          {fields.map(({ key, label, limit }) => {
            const fieldLabel = key === "cost" ? `${label} (${trip.currency}, optional)` : label;
            return <View key={key} style={{ gap: 5 }}>
              <Text style={styles.label}>{fieldLabel}</Text>
              <TextInput style={styles.input} accessibilityLabel={fieldLabel} maxLength={limit}
                editable={!busy} multiline={key === "notes"} value={draft[key]}
                keyboardType={key === "cost" ? "decimal-pad" : key === "bookingUrl" ? "url" : "default"}
                onChangeText={value => setDraft(current => ({ ...current, [key]: value }))} />
            </View>;
          })}
          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
        <View style={editorSheet.actions}>
          <View style={{ flex: 1 }}><Button label="Cancel" secondary disabled={busy} onPress={cancel} /></View>
          <View style={{ flex: 1 }}><Button label={busy ? "Posting…" : "Post idea"} disabled={busy} onPress={() => void save()} /></View>
        </View>
      </View>
    </View>
  </Modal>;
}
