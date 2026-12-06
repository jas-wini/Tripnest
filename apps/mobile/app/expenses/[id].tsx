import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { expenseCategories, type Expense, type ExpenseCategory, type ExpenseLedgerKind } from "../../../../src/lib/expenses";
import { minorAmount } from "../../../../src/lib/money";
import { tripApi } from "../../src/api";
import { categories, ExpenseEditor, type LedgerTrip } from "../../src/expense-editor";
import { ExpenseReportButton } from "../../src/expense-report";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, styles, tripDateRange } from "../../src/ui";

type Page = {
  trip: LedgerTrip; count: number; items: Expense[]; nextCursor: string | null;
  summary: { currency: string; totalMinor: string; byCategory: { category: ExpenseCategory; totalMinor: string }[] };
};

export default function Expenses() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const [kind, setKind] = useState<ExpenseLedgerKind>("personal");
  const group = kind === "group";
  const path = `/api/trips/${encodeURIComponent(id ?? "")}/expenses/${kind}`;
  const [category, setCategory] = useState<ExpenseCategory>();
  const [focused, setFocused] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [editor, setEditor] = useState<{ expense?: Expense }>();
  const request = useRef<AbortController | null>(null);
  const deletePending = useRef(false);

  const load = useCallback(async (cursor?: string) => {
    if (!id || !user) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const query = new URLSearchParams();
    if (focused) query.set("expense", focused);
    else if (category) query.set("category", category);
    if (cursor) query.set("cursor", cursor);
    try {
      const result = await tripApi<Page>(user, `${path}?${query}`, { signal: controller.signal });
      if (!controller.signal.aborted) setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load your expenses.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [id, user, path, category, focused]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load, attempt]));

  function changeLedger(next: ExpenseLedgerKind) {
    if (next === kind || deletePending.current || (next === "group" && !page?.trip.active)) return;
    request.current?.abort();
    setPage(undefined);
    setFocused(undefined);
    setCategory(undefined);
    setError("");
    setFeedback("");
    setBusy(true);
    setKind(next);
  }

  function changeFilter(nextCategory?: ExpenseCategory) {
    request.current?.abort();
    setFeedback("");
    setFocused(undefined);
    setCategory(nextCategory);
    setPage(current => current && { ...current, items: [], nextCursor: null });
    setBusy(true);
  }

  function showSaved(expense: Expense) {
    setEditor(undefined);
    setFeedback(`Saved ${expense.description}.`);
    setCategory(undefined);
    setFocused(expense.id);
    setPage(current => current && { ...current, items: [expense], nextCursor: null });
    setAttempt(current => current + 1);
  }

  function confirmRemove(expense: Expense) {
    if (!user || deletePending.current) return;
    Alert.alert("Delete expense?", expense.description, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        if (deletePending.current) return;
        deletePending.current = true;
        setRemoving(true);
        setFeedback("");
        setError("");
        void tripApi<void>(user, `${path}/${expense.id}`, { method: "DELETE" })
          .then(() => {
            setPage(current => current && { ...current, items: current.items.filter(row => row.id !== expense.id) });
            setFocused(undefined);
            setFeedback("Expense deleted.");
            setAttempt(current => current + 1);
          })
          .catch(reason => setError(reason instanceof Error ? reason.message : "Could not delete the expense."))
          .finally(() => { deletePending.current = false; setRemoving(false); });
      } },
    ]);
  }

  const trip = page?.trip;
  const summary = page?.summary;
  return <Screen warm account={user?.displayName} back={() => {
    if (router.canGoBack()) router.back();
    else if (trip?.active) router.replace({ pathname: "/trip/[id]", params: { id } });
    else router.replace("/expense-history");
  }}>
    {trip && <View>
      <Text style={styles.heading}>{trip.name}</Text>
      <Text style={styles.small}>{trip.destination ? `${trip.destination} · ` : ""}{tripDateRange(trip.startDate, trip.endDate)}</Text>
    </View>}
    <View style={styles.row}><Icon name="account-balance-wallet" /><Text accessibilityRole="header" style={[styles.title, styles.rowContent]}>{group ? "Group Expenses" : "Personal Expenses"}</Text></View>
    {(trip?.active || group) && <View style={[styles.row, { alignItems: "stretch" }]}>
      <View style={styles.rowContent}>
        <Button label="Personal" secondary selected={!group} disabled={removing} onPress={() => { if (group) changeLedger("personal"); }} />
      </View>
      {trip?.active && <View style={styles.rowContent}>
        <Button label="Group" secondary selected={group} disabled={removing} onPress={() => { if (!group) changeLedger("group"); }} />
      </View>}
    </View>}
    <View style={[styles.card, styles.row]}><Icon name={group ? "groups" : "lock-outline"} />
      <Text style={[styles.small, { flex: 1 }]}>{group ? "Active trip members can see these payments." : "Only you can see your personal expenses."}</Text>
    </View>
    {trip?.active && <Button label="Add expense" icon="add" onPress={() => setEditor({})} />}
    {trip && user && <ExpenseReportButton key={`${trip.id}-${kind}`} tripId={trip.id} user={user} kind={kind} />}
    {trip && !trip.active && <Text style={styles.small}>This personal ledger is read-only.</Text>}
    {summary && <View style={styles.card}>
      <Text style={styles.label}>{group ? "Group total spent" : "Total personal expenses"}</Text>
      <Text style={styles.title}>{minorAmount(summary.totalMinor, summary.currency)}</Text>
      <Text style={styles.small}>{page.count} {page.count === 1 ? "expense" : "expenses"} recorded</Text>
      {summary.byCategory.length > 0 && <Text style={styles.label}>By category</Text>}
      {summary.byCategory.map(({ category, totalMinor }) => <View key={category} style={[styles.row, { justifyContent: "space-between" }]}>
        <Text style={[styles.body, styles.rowContent]}>{expenseCategories[category]}</Text>
        <Text style={[styles.label, styles.trailingAmount]}>{minorAmount(totalMinor, summary.currency)}</Text>
      </View>)}
    </View>}
    <Text accessibilityRole="header" style={styles.heading}>{focused ? "Expense details" : "Expense ledger"}</Text>
    {focused ? <Button label="Back to all expenses" plain icon="arrow-back" onPress={() => changeFilter()} />
      : <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={{ alignItems: "center", gap: 8 }}>
          <Button label="All" secondary selected={!category} disabled={!category} onPress={() => changeFilter()} />
          {categories.map(([key, name]) => <Button key={key} label={name} secondary selected={category === key}
            disabled={category === key} onPress={() => changeFilter(key)} />)}
        </ScrollView>}
    {feedback ? <Text accessibilityLiveRegion="polite" style={styles.body}>{feedback}</Text> : null}
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
    {busy && <Text style={styles.body}>Loading expenses…</Text>}
    {page && !page.items.length && !busy && <View style={styles.card}>
      <Text style={styles.body}>{focused ? "This expense is unavailable." : "No expenses in this view."}</Text>
    </View>}
    {trip && page?.items.map(expense => {
      const canEdit = trip.active && (!group || trip.role === "organizer" || (!!user && expense.createdBy === user.uid));
      return <View key={expense.id} style={styles.card}>
        <View style={[styles.row, { alignItems: "flex-start" }]}>
          <Text style={[styles.heading, styles.rowContent]}>{expense.description}</Text>
          <Text style={[styles.heading, styles.trailingAmount]}>{minorAmount(expense.amountMinor, trip.currency)}</Text>
        </View>
        <Text style={styles.small}>{tripDateRange(expense.paymentDate, expense.paymentDate)} · {expenseCategories[expense.category]}</Text>
        {group && <Text style={styles.small}>Paid by {expense.payerDisplayName || "Tripnest traveler"}{expense.payerId === user?.uid ? " (you)" : ""}</Text>}
        {expense.activity && <Button label={expense.activity.title} icon="link" plain onPress={() => {
          if (expense.activity) router.push({ pathname: "/itinerary/[id]", params: { id, day: expense.activity.date } });
        }} />}
        {canEdit && <View style={styles.row}>
          <Button label="Edit" icon="edit" secondary disabled={removing} onPress={() => setEditor({ expense })} />
          <Button label="Delete" plain disabled={removing} onPress={() => confirmRemove(expense)} />
        </View>}
      </View>;
    })}
    {page?.nextCursor && <Button label="More expenses" secondary disabled={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
    {editor && trip?.active && user && <ExpenseEditor trip={trip} user={user} kind={kind} expense={editor.expense}
      onCancel={() => setEditor(undefined)} onSaved={showSaved} />}
  </Screen>;
}
