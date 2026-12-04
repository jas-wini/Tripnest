import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, BackHandler, Text, View } from "react-native";
import { TripApiError, tripApi, type Trip } from "../../src/api";
import { InviteManagement } from "../../src/invite-management";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles } from "../../src/ui";

type Member = { userId: string; displayName?: string; role: Trip["role"]; joinedAt: string };
type Page = { items: Member[]; nextCursor: string | null };
const joinedDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export default function People() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useSession();
  const path = `/api/trips/${encodeURIComponent(id ?? "")}`;
  const [trip, setTrip] = useState<Trip>();
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [leaveError, setLeaveError] = useState("");
  const request = useRef<AbortController | null>(null);
  const leavePending = useRef(false);
  const focus = useRef<symbol | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (!user || !id) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const [result, details] = await Promise.all([
        tripApi<Page>(user, `${path}/members${query}`, { signal: controller.signal }),
        cursor ? undefined : tripApi<Trip>(user, path, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (details) setTrip(details);
      setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(member => !previous.items.some(row => row.userId === member.userId))] }
        : result);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof TripApiError && [401, 403, 404].includes(reason.status)) {
        setTrip(undefined);
        setPage(undefined);
      }
      setError(reason instanceof Error ? reason.message : "Could not load trip members.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [id, path, user]);

  useFocusEffect(useCallback(() => {
    focus.current = Symbol();
    const back = BackHandler.addEventListener("hardwareBackPress", () => leavePending.current);
    void load();
    return () => {
      focus.current = null;
      back.remove();
      request.current?.abort();
      request.current = null;
    };
  }, [load]));

  async function leave() {
    const started = focus.current;
    if (!user || leavePending.current || !started) return;
    leavePending.current = true;
    setLeaving(true);
    setLeaveError("");
    try {
      await tripApi<void>(user, `${path}/members/me`, { method: "DELETE" });
      if (focus.current === started) navigation.dispatch({
        type: "RESET",
        payload: {
          index: 1,
          routes: [{ name: "my-trips" }, { name: "expense-history", params: { left: "1" } }],
        },
      });
    } catch (reason) {
      if (focus.current === started) setLeaveError(reason instanceof Error ? reason.message : "Could not confirm that you left. Try again.");
    } finally {
      leavePending.current = false;
      setLeaving(false);
    }
  }

  function confirmLeave() {
    Alert.alert("Leave trip?", "You’ll lose access to shared trip content. Your personal expenses and reports will still be available in Expense History.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave trip", style: "destructive", onPress: () => void leave() },
    ]);
  }

  return <Screen warm account={user?.displayName} backDisabled={leaving} back={() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/trip/[id]", params: { id } });
  }}>
    {trip && <Text style={styles.heading}>{trip.name}</Text>}
    <View style={styles.row}><Icon name="group" /><Text accessibilityRole="header" style={styles.title}>People</Text></View>
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
    {busy && <Text style={styles.body}>Loading trip members…</Text>}
    {page && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{page.nextCursor ? "Members" : `Members (${page.items.length})`}</Text>
      <Text style={styles.small}>Everyone currently on this trip.</Text>
      {page.items.map(member => {
        const name = member.displayName || "Tripnest traveler";
        const initials = name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
        return <View key={member.userId} style={[styles.row, { paddingVertical: 8 }]}>
          <View style={[styles.avatar, { backgroundColor: palette.header }]}><Text style={styles.avatarText}>{initials}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>{name}{member.userId === user?.uid ? " (you)" : ""}</Text>
            <Text style={styles.small}>Joined {joinedDate.format(new Date(member.joinedAt))}</Text>
          </View>
          <View style={styles.badge}><Text style={styles.badgeText}>{member.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>;
      })}
      {page.nextCursor && <Button label="More members" secondary disabled={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
    </View>}
    {trip?.role === "organizer" && user && <InviteManagement trip={trip} user={user} />}
    {trip?.role === "traveler" && <View style={styles.card}>
      <Text style={styles.heading}>Leave trip</Text>
      <Text style={styles.small}>Your personal ledger and reports will remain available.</Text>
      <Button label={leaving ? "Leaving…" : "Leave trip"} secondary disabled={leaving} onPress={confirmLeave} />
      {leaveError ? <ErrorText>{leaveError}</ErrorText> : null}
    </View>}
  </Screen>;
}
