import { useFocusEffect, useRouter } from "expo-router";
import { signOut } from "firebase/auth";
import { useCallback, useRef, useState } from "react";
import { Alert, Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tripApi, type Trip, type TripPage } from "../src/api";
import { TripCover } from "../src/cover";
import { mobileAuth } from "../src/auth";
import { useSession } from "../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles, tripDateRange } from "../src/ui";

export default function MyTrips() {
  const router = useRouter();
  const { user } = useSession();
  const { top, right } = useSafeAreaInsets();
  const [accountMenu, setAccountMenu] = useState(false);
  const [accountError, setAccountError] = useState("");
  const account = user ? user.displayName?.trim() || user.email || "Tripnest traveler" : undefined;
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

  function confirmSignOut() {
    setAccountMenu(false);
    setAccountError("");
    Alert.alert("Sign out of Tripnest?", "You can sign back in to access your trips.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => {
        void signOut(mobileAuth()).catch(() => setAccountError("Could not sign out. Try again."));
      } },
    ]);
  }

  const [first, ...remaining] = items;
  return <Screen home account={account} onAccountPress={account ? () => setAccountMenu(true) : undefined} accountExpanded={accountMenu}>
    {accountMenu && account && <Modal transparent visible statusBarTranslucent animationType="fade" onRequestClose={() => setAccountMenu(false)}>
      <View style={{ flex: 1 }}>
        <Pressable accessibilityLabel="Dismiss account menu" accessibilityRole="button" onPress={() => setAccountMenu(false)}
          style={{ position: "absolute", inset: 0, backgroundColor: palette.plum + "40" }} />
        <View accessibilityViewIsModal style={[styles.card, {
          alignSelf: "flex-end", marginTop: top + 56, marginRight: right + 20, marginLeft: 20, minWidth: 180,
        }]}>
          <Text accessibilityRole="header" style={styles.label}>{account}</Text>
          <Button label="Sign out" icon="logout" plain onPress={confirmSignOut} />
        </View>
      </View>
    </Modal>}
    {accountError ? <ErrorText>{accountError}</ErrorText> : null}
    <View style={{ gap: 4 }}>
      <View style={[styles.row, { justifyContent: "space-between", flexWrap: "wrap", columnGap: 12, rowGap: 6 }]}>
        <Text accessibilityRole="header" style={[styles.title, { flexShrink: 1 }]}>My Trips</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/expense-history")}
          style={({ pressed }) => [styles.row, {
            minHeight: 44, paddingHorizontal: 12, paddingVertical: 6, gap: 6,
            backgroundColor: pressed ? palette.field : palette.pink, borderRadius: 22,
          }]}>
          <Icon name="receipt-long" size={17} />
          <Text style={[styles.label, { flexShrink: 1, color: palette.plum }]}>Expense history</Text>
        </Pressable>
      </View>
      <Text style={styles.body}>Trips you’ve created or joined.</Text>
    </View>
    <Button label="Create trip" icon="add" onPress={() => router.push("/new-trip")} />
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" onPress={() => void load()} secondary /></> : null}
    {busy && <Text style={styles.body}>Loading trips…</Text>}
    {!busy && !error && !first && <View style={styles.card}><Text style={styles.heading}>No trips yet</Text></View>}
    {first && <View style={styles.card}>
      <TripCover trip={first} />
      <View style={{ gap: 8 }}>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <View style={[styles.row, styles.rowContent]}>
            <Icon name="place" size={16} />
            <Text style={[styles.small, styles.rowContent]}>{first.destination}</Text>
          </View>
          <View style={styles.badge}><Text style={styles.badgeText}>{first.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>
        <Text style={styles.heading}>{first.name}</Text>
        <View style={styles.row}>
          <Icon name="calendar-today" size={16} />
          <Text style={[styles.small, styles.rowContent]}>{tripDateRange(first.startDate, first.endDate)}</Text>
        </View>
        <Button label="Open trip" icon="arrow-forward" onPress={() => open(first)} />
      </View>
    </View>}
    {remaining.length > 0 && <Text accessibilityRole="header" style={styles.heading}>Other trips</Text>}
    {remaining.map(trip => <Pressable accessibilityRole="button" accessibilityLabel={`Open ${trip.name}`}
      key={trip.id} onPress={() => open(trip)} style={[styles.card, styles.row, { padding: 12, gap: 12 }]}>
      <TripCover trip={trip} style={{ width: 68, height: 68, borderRadius: 9, flexShrink: 0 }} />
      <View style={[styles.rowContent, { gap: 3 }]}>
        <Text style={styles.label}>{trip.name}</Text>
        <Text style={styles.small}>{trip.destination} · {trip.role === "organizer" ? "Organizer" : "Traveler"}</Text>
        <Text style={styles.small}>{tripDateRange(trip.startDate, trip.endDate)}</Text>
      </View>
      <Icon name="chevron-right" />
    </Pressable>)}
    {cursor && <Button label="More trips" onPress={() => void load(cursor)} disabled={busy} secondary />}
  </Screen>;
}
