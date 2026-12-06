import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { minorAmount } from "../../../src/lib/money";
import { tripApi } from "../src/api";
import { ExpenseReportButton } from "../src/expense-report";
import { useSession } from "../src/session";
import { Button, ErrorText, Icon, Screen, styles, tripDateRange } from "../src/ui";

type HistoryTrip = {
  id: string; name: string; startDate: string; endDate: string; currency: string; paymentCount: number;
  totalMinor: string; role: "organizer" | "traveler"; status: "active" | "left" | "archived";
};
type Page = {
  items: HistoryTrip[]; tripCount: number; recordedTripCount: number; nextCursor: string | null;
  totals: { currency: string; totalMinor: string }[];
};

export default function ExpenseHistory() {
  const router = useRouter();
  const { left } = useLocalSearchParams<{ left?: string }>();
  const { user } = useSession();
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (!user) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const result = await tripApi<Page>(user, "/api/me/personal-expenses" + query, { signal: controller.signal });
      if (!controller.signal.aborted) setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load expense history.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [user]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]));

  return <Screen warm account={user?.displayName} back={() => router.dismissTo("/my-trips")}>
    <View style={styles.row}><Icon name="account-balance-wallet" /><Text accessibilityRole="header" style={[styles.title, styles.rowContent]}>Expense history</Text></View>
    <View style={[styles.card, styles.row]}>
      <Icon name="lock-outline" />
      <Text style={[styles.body, { flex: 1 }]}>Your personal expenses across trips. Only you can see them.</Text>
    </View>
    {left === "1" && <Text accessibilityLiveRegion="polite" style={styles.body}>
      You left the trip. Your personal expenses and reports are still available here.
    </Text>}
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
    {busy && <Text style={styles.body}>Loading expense history…</Text>}
    {page && <>
      <View style={styles.card}>
        <Text style={styles.heading}>Total personal spend</Text>
        {page.totals.length ? page.totals.map(({ currency, totalMinor }) => <View key={currency} style={[styles.row, { justifyContent: "space-between" }]}>
          <Text style={[styles.heading, styles.rowContent]}>{minorAmount(totalMinor, currency)}</Text>
          <Text style={[styles.small, styles.trailingAmount]}>{currency}</Text>
        </View>) : <Text style={styles.body}>No expenses recorded yet.</Text>}
        <Text style={styles.small}>{page.recordedTripCount} of {page.tripCount} trips have expenses</Text>
      </View>
      <Text accessibilityRole="header" style={styles.heading}>Trip expense ledgers</Text>
      {!page.items.length && <View style={styles.card}><Text style={styles.body}>No trip ledgers yet.</Text></View>}
      {page.items.map(trip => <View key={trip.id} style={styles.card}>
        <View style={[styles.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
          <Text style={[styles.heading, { flexGrow: 1, flexShrink: 1 }]}>{trip.name}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>{trip.status === "archived" ? "Archived trip"
            : trip.status === "left" ? "You left this trip" : trip.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>
        <Text style={styles.small}>{tripDateRange(trip.startDate, trip.endDate)} · {trip.currency}</Text>
        <Text style={styles.label}>{trip.paymentCount ? `Your spend · ${minorAmount(trip.totalMinor, trip.currency)}` : "No expenses yet"}</Text>
        <Button label="View ledger" icon="visibility" plain
          onPress={() => router.push({ pathname: "/expenses/[id]", params: { id: trip.id } })} />
        {user && trip.paymentCount > 0 && <ExpenseReportButton user={user} tripId={trip.id} kind="personal" />}
      </View>)}
      {page.nextCursor && <Button label="More trips" secondary disabled={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
    </>}
  </Screen>;
}
