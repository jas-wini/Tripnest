import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import { expenseCategories, type Expense, type ExpenseCategory } from "../../../src/lib/expenses";
import type { ItineraryItem } from "../../../src/lib/itinerary";
import { decimalToMinor, minorToDecimal } from "../../../src/lib/money";
import { isCalendarDate, tripCalendar } from "../../../src/lib/trip-calendar";
import { tripApi } from "./api";
import { OptionPicker } from "./option-picker";
import { pendingSubmissionKey } from "./submission-key";
import { Button, ErrorText, editorSheet, styles } from "./ui";

export const categories = Object.entries(expenseCategories) as [ExpenseCategory, string][];

export type LedgerTrip = {
  id: string; name: string; currency: string; startDate: string; endDate: string;
  active: boolean; archived: boolean; destination?: string;
};

export function ExpenseEditor({ trip, user, expense, onCancel, onSaved }: {
  trip: LedgerTrip; user: User; expense?: Expense; onCancel: () => void; onSaved: (expense: Expense) => void;
}) {
  const [draft, setDraft] = useState(() => ({
    description: expense?.description ?? "",
    amount: expense ? minorToDecimal(expense.amountMinor, trip.currency) : "",
    category: expense?.category ?? ("other" as ExpenseCategory),
    paymentDate: expense?.paymentDate ?? tripCalendar().date,
    itineraryItemId: expense?.itineraryItemId ?? "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const root = `/api/trips/${trip.id}`;

  async function save() {
    if (saving.current) return;
    setError("");
    const description = draft.description.trim();
    const amountMinor = decimalToMinor(draft.amount.trim(), trip.currency);
    const paymentDate = draft.paymentDate.trim();
    if (!description) return setError("Enter an expense description.");
    if (!amountMinor || amountMinor === "0") return setError(`Enter a positive amount in ${trip.currency}.`);
    if (!isCalendarDate(paymentDate)) return setError("Enter a valid payment date.");

    const values = { description, amountMinor, category: draft.category, paymentDate,
      itineraryItemId: draft.itineraryItemId || null };
    const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
      expense ? value !== (expense[key as keyof typeof values] ?? null) : value !== null,
    ));
    if (!Object.keys(changes).length) return onCancel();

    saving.current = true;
    setBusy(true);
    try {
      const body = JSON.stringify(changes);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = expense ? undefined : await pendingSubmissionKey(`tripnest.personalExpense.${user.uid}.${trip.id}`, body);
      if (submission) headers.set("Idempotency-Key", submission.key);
      const result = await tripApi<Expense>(user, `${root}/expenses/personal${expense ? `/${expense.id}` : ""}`, {
        method: expense ? "PATCH" : "POST", headers, body,
      });
      await submission?.clear();
      onSaved(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the expense. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const cancel = () => { if (!saving.current) onCancel(); };
  return <Modal visible transparent animationType="slide" onRequestClose={cancel}>
    <View style={editorSheet.backdrop}><View style={editorSheet.panel} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={editorSheet.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.heading}>{expense ? "Edit expense" : "Add expense"}</Text>
        <Text style={styles.label}>Description</Text>
        <TextInput accessibilityLabel="Description" style={styles.input} value={draft.description}
          onChangeText={description => setDraft(current => ({ ...current, description }))} maxLength={160} editable={!busy} />
        <Text style={styles.label}>Amount ({trip.currency})</Text>
        <TextInput accessibilityLabel={`Amount (${trip.currency})`} keyboardType="decimal-pad" style={styles.input}
          value={draft.amount} onChangeText={amount => setDraft(current => ({ ...current, amount }))} maxLength={23} editable={!busy} />
        <Text style={styles.label}>Category</Text>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          {categories.map(([category, label]) => <Button key={category} label={label} secondary selected={draft.category === category}
            disabled={busy} onPress={() => setDraft(current => ({ ...current, category }))} />)}
        </View>
        <Text style={styles.label}>Payment date</Text>
        <TextInput accessibilityLabel="Payment date" placeholder="YYYY-MM-DD" style={styles.input} value={draft.paymentDate}
          onChangeText={paymentDate => setDraft(current => ({ ...current, paymentDate }))} maxLength={10} editable={!busy} />
        <OptionPicker label="Linked itinerary activity (optional)" empty="No linked activity" value={draft.itineraryItemId} disabled={busy}
          initial={expense?.itineraryItemId ? { id: expense.itineraryItemId, label: expense.activity?.title || "Current activity" } : undefined}
          load={async (signal, cursor) => {
            const query = new URLSearchParams({ limit: "20" });
            if (cursor) query.set("cursor", cursor);
            const page = await tripApi<{ items: ItineraryItem[]; nextCursor: string | null }>(user, `${root}/itinerary?${query}`, { signal });
            return { ...page, items: page.items.map(item => ({ id: item.id, label: `${item.title} · ${item.date}` })) };
          }}
          onChange={itineraryItemId => setDraft(current => ({ ...current, itineraryItemId }))} />
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ScrollView>
      <View style={editorSheet.actions}>
        <View style={{ flex: 1 }}><Button label="Cancel" secondary disabled={busy} onPress={cancel} /></View>
        <View style={{ flex: 1 }}><Button label={busy ? "Saving…" : "Save expense"} disabled={busy} onPress={() => void save()} /></View>
      </View>
    </View></View>
  </Modal>;
}
