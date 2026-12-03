import { useFocusEffect, useRouter } from "expo-router";
import { signOut } from "firebase/auth";
import { useCallback, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tripApi, type Trip, type TripPage } from "../src/api";
import { TripCover } from "../src/cover";
import { mobileAuth } from "../src/auth";
import { useSession } from "../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles, tripDateRange } from "../src/ui";

export default function MyTrips() {
  const router = useRouter();
  const { user } = useSession();
  const request = useRef<AbortController | null>(null);
  const [items, setItems] = useState<Trip[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (after?: string) => {
    if (!user) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    try {
      const query = after ? `?cursor=${encodeURIComponent(after)}` : "";
      const page = await tripApi<TripPage>(user, "/api/trips" + query, { signal });
      if (signal.aborted) return;
      setItems(current => after ? [...current, ...page.items.filter(item => !current.some(previous => previous.id === item.id))] : page.items);
      setCursor(page.nextCursor);
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load trips.");
    } finally {
      if (!signal.aborted) {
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

  function open(trip: Trip) {
    router.push({ pathname: "/trip/[id]", params: { id: trip.id } });
  }

  const [first, ...remaining] = items;
  return <Screen account={user?.displayName}>
    <View style={[styles.row, { flexWrap: "wrap" }]}>
      <View style={[styles.badge, { backgroundColor: palette.header }]}>
        <Text style={[styles.badgeText, { color: "white" }]}>My Trips</Text>
      </View>
      <Button label="Expense history" plain onPress={() => router.push("/expense-history")} />
    </View>
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={styles.title}>My Trips</Text>
      <Text style={styles.body}>Trips you organize or have joined.</Text>
    </View>
    <Button label="Create trip" icon="add" onPress={() => router.push("/new-trip")} />
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" onPress={() => void load()} secondary /></> : null}
    {busy && <Text style={styles.body}>Loading trips…</Text>}
    {!busy && !error && !first && <View style={styles.card}><Text style={styles.heading}>No trips yet</Text></View>}
    {first && <View style={[styles.card, { padding: 12 }]}>
      <TripCover trip={first} />
      <View style={{ padding: 4, gap: 7 }}>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <Text style={[styles.small, { flexShrink: 1 }]}><Icon name="place" size={15} /> {first.destination}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>{first.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>
        <Text style={styles.heading}>{first.name}</Text>
        <Text style={styles.small}><Icon name="calendar-today" size={14} /> {tripDateRange(first.startDate, first.endDate)}</Text>
        <Button label="Open trip" icon="arrow-forward" onPress={() => open(first)} />
      </View>
    </View>}
    {remaining.length > 0 && <Text accessibilityRole="header" style={styles.heading}>Other trips</Text>}
    {remaining.map(trip => <Pressable accessibilityRole="button" accessibilityLabel={`Open ${trip.name}`}
      key={trip.id} onPress={() => open(trip)} style={[styles.card, styles.row, { padding: 10, gap: 12 }]}>
      <TripCover trip={trip} style={{ width: 78, aspectRatio: 1, borderRadius: 9 }} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.small}>{trip.destination} · {trip.role === "organizer" ? "Organizer" : "Traveler"}</Text>
        <Text style={styles.label}>{trip.name}</Text>
        <Text style={styles.small}>{tripDateRange(trip.startDate, trip.endDate)}</Text>
      </View>
      <Icon name="chevron-right" />
    </Pressable>)}
    {cursor && <Button label="More trips" onPress={() => void load(cursor)} disabled={busy} secondary />}
    <Button label="Sign out" onPress={() => void signOut(mobileAuth()).catch(() => setError("Could not sign out. Try again."))} plain />
  </Screen>;
}
