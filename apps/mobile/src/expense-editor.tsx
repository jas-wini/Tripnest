import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { expenseCategories, type Expense, type ExpenseCategory, type ExpenseLedgerKind } from "../../../src/lib/expenses";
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
  active: boolean; archived: boolean; destination?: string; role?: "organizer" | "traveler";
};

export function ExpenseEditor({ trip, user, kind, expense, onCancel, onSaved }: {
  trip: LedgerTrip; user: User; kind: ExpenseLedgerKind; expense?: Expense; onCancel: () => void; onSaved: (expense: Expense) => void;
}) {
  const [draft, setDraft] = useState(() => ({
    description: expense?.description ?? "",
    amount: expense ? minorToDecimal(expense.amountMinor, trip.currency) : "",
    category: expense?.category ?? ("other" as ExpenseCategory),
    paymentDate: expense?.paymentDate ?? tripCalendar().date,
    itineraryItemId: expense?.itineraryItemId ?? "",
    payerId: expense?.payerId ?? user.uid,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"description" | "amount" | "paymentDate", string>>>({});
  const saving = useRef(false);
  const group = kind === "group";
  const payerLabel = (id: string, name?: string) => id === user.uid
    ? `${name || user.displayName || "You"}${name || user.displayName ? " (you)" : ""}`
    : name || "Tripnest traveler";
  const initialPayer = expense?.payerId
    ? { id: expense.payerId, label: payerLabel(expense.payerId, expense.payerDisplayName) }
    : { id: user.uid, label: payerLabel(user.uid) };
  const root = `/api/trips/${trip.id}`;

  async function save() {
    if (saving.current) return;
    setError("");
    const description = draft.description.trim();
    const amountMinor = decimalToMinor(draft.amount.trim(), trip.currency);
    const paymentDate = draft.paymentDate.trim();
    const errors = {
      description: description ? undefined : "Enter an expense description.",
      amount: !amountMinor || amountMinor === "0" ? `Enter a positive amount in ${trip.currency}.` : undefined,
      paymentDate: isCalendarDate(paymentDate) ? undefined : "Enter a date as YYYY-MM-DD.",
    };
    setFieldErrors(errors);
    if (!amountMinor || Object.values(errors).some(Boolean)) return;

    const values = { description, amountMinor, category: draft.category, paymentDate,
      itineraryItemId: draft.itineraryItemId || null, ...(group ? { payerId: draft.payerId } : {}) };
    const changes = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
      expense ? value !== (expense[key as keyof typeof values] ?? null) : value !== null,
    ));
    if (!Object.keys(changes).length) return onCancel();

    saving.current = true;
    setBusy(true);
    try {
      const body = JSON.stringify(changes);
      const headers = new Headers({ "Content-Type": "application/json" });
      const submission = expense ? undefined : await pendingSubmissionKey(`tripnest.${kind}Expense.${user.uid}.${trip.id}`, body);
      if (submission) headers.set("Idempotency-Key", submission.key);
      const result = await tripApi<Expense>(user, `${root}/expenses/${kind}${expense ? `/${expense.id}` : ""}`, {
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
    <KeyboardAvoidingView style={editorSheet.backdrop} behavior={Platform.OS === "android" ? "height" : "padding"}>
      <View style={editorSheet.panel} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={editorSheet.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.heading}>{expense ? "Edit expense" : "Add expense"}</Text>
          <Text style={styles.label}>Description</Text>
          <TextInput accessibilityLabel="Description" style={styles.input} value={draft.description}
            onChangeText={description => {
              setDraft(current => ({ ...current, description }));
              setFieldErrors(current => ({ ...current, description: undefined }));
            }} maxLength={160} editable={!busy} />
          {fieldErrors.description ? <ErrorText>{fieldErrors.description}</ErrorText> : null}
          <Text style={styles.label}>Amount ({trip.currency})</Text>
          <TextInput accessibilityLabel={`Amount (${trip.currency})`} keyboardType="decimal-pad" style={styles.input}
            value={draft.amount} onChangeText={amount => {
              setDraft(current => ({ ...current, amount }));
              setFieldErrors(current => ({ ...current, amount: undefined }));
            }} maxLength={23} editable={!busy} />
          {fieldErrors.amount ? <ErrorText>{fieldErrors.amount}</ErrorText> : null}
          <Text style={styles.label}>Category</Text>
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            {categories.map(([category, label]) => <Button key={category} label={label} secondary selected={draft.category === category}
              disabled={busy} onPress={() => setDraft(current => ({ ...current, category }))} />)}
          </View>
          <Text style={styles.label}>Payment date</Text>
          <TextInput accessibilityLabel="Payment date" placeholder="YYYY-MM-DD" style={styles.input} value={draft.paymentDate}
            onChangeText={paymentDate => {
              setDraft(current => ({ ...current, paymentDate }));
              setFieldErrors(current => ({ ...current, paymentDate: undefined }));
            }} maxLength={10} editable={!busy} />
          {fieldErrors.paymentDate ? <ErrorText>{fieldErrors.paymentDate}</ErrorText> : null}
          {group && <OptionPicker label="Paid by" empty="Choose payer" required value={draft.payerId} disabled={busy}
            initial={initialPayer}
            load={async (signal, cursor) => {
              const query = new URLSearchParams({ limit: "20" });
              if (cursor) query.set("cursor", cursor);
              const page = await tripApi<{ items: { userId: string; displayName?: string }[]; nextCursor: string | null }>(
                user, `${root}/members?${query}`, { signal },
              );
              return { ...page, items: page.items.map(member => ({ id: member.userId, label: payerLabel(member.userId, member.displayName) })) };
            }}
            onChange={payerId => setDraft(current => ({ ...current, payerId }))} />}
          <OptionPicker label="Linked itinerary activity (optional)" empty="No linked activity" value={draft.itineraryItemId} disabled={busy}
            initial={expense?.itineraryItemId ? { id: expense.itineraryItemId, label: expense.activity?.title || "Current activity" } : undefined}
            load={async (signal, cursor) => {
              const query = new URLSearchParams({ limit: "20" });
              if (cursor) query.set("cursor", cursor);
              const page = await tripApi<{ items: ItineraryItem[]; nextCursor: string | null }>(user, `${root}/itinerary?${query}`, { signal });
              return { ...page, items: page.items.map(item => ({ id: item.id, label: `${item.title} · ${item.date}` })) };
            }}
            onChange={itineraryItemId => setDraft(current => ({ ...current, itineraryItemId }))} />
          {group && <Text style={styles.small}>All active trip members can see this expense.</Text>}
          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
        <View style={editorSheet.actions}>
          <View style={{ flex: 1 }}><Button label="Cancel" secondary disabled={busy} onPress={cancel} /></View>
          <View style={{ flex: 1 }}><Button label={busy ? "Saving…" : "Save expense"} disabled={busy} onPress={() => void save()} /></View>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
