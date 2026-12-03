import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { isCalendarDate } from "../../../../src/lib/trip-calendar";
import type { ItineraryItem } from "../../../../src/lib/itinerary";
import { ActivityEditor } from "../../src/activity-editor";
import { tripApi, type Trip } from "../../src/api";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, styles, tripDateRange } from "../../src/ui";

type Page = { items: ItineraryItem[]; nextCursor: string | null };
const daysPerWindow = 7;
const millisecondsPerDay = 86_400_000;
const chipDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * millisecondsPerDay).toISOString().slice(0, 10);
}

export default function Itinerary() {
  const { id, day: requestedDay } = useLocalSearchParams<{ id: string; day?: string }>();
  const router = useRouter();
  const { user } = useSession();
  const path = `/api/trips/${encodeURIComponent(id ?? "")}`;
  const [trip, setTrip] = useState<Trip>();
  const [windowStart, setWindowStart] = useState<string>();
  const [selectedDay, setDay] = useState<string>();
  const [usesInitialDay, setUsesInitialDay] = useState(true);
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [busy, setBusy] = useState(true);
  const [saved, setSaved] = useState("");
  const [tripAttempt, setTripAttempt] = useState(0);
  const [listAttempt, setListAttempt] = useState(0);
  const [editor, setEditor] = useState<{ day: string; item?: ItineraryItem }>();
  const [removing, setRemoving] = useState(false);
  const deletePending = useRef(false);
  const listRequest = useRef<AbortController | null>(null);

  useFocusEffect(useCallback(() => {
    if (!id || !user) return;
    const controller = new AbortController();
    setError("");
    void tripApi<Trip>(user, path, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setTrip(data); })
      .catch(reason => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not open this trip.");
      });
    return () => controller.abort();
  }, [id, user, path, tripAttempt]));

  const candidate = usesInitialDay ? requestedDay : selectedDay;
  const day = trip && typeof candidate === "string" && isCalendarDate(candidate) &&
    candidate >= trip.startDate && candidate <= trip.endDate ? candidate : undefined;
  const offset = trip && day ? Math.floor((Date.parse(day) - Date.parse(trip.startDate)) / millisecondsPerDay) : 0;
  const start = day && trip ? shift(trip.startDate, Math.floor(offset / daysPerWindow) * daysPerWindow)
    : windowStart ?? trip?.startDate;
  const end = start && trip
    ? new Date(Math.min(Date.parse(start) + (daysPerWindow - 1) * millisecondsPerDay, Date.parse(trip.endDate))).toISOString().slice(0, 10)
    : undefined;
  const from = day ?? start;
  const to = day ?? end;
  const load = useCallback(async (cursor?: string) => {
    if (!user || !from || !to) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setBusy(true);
    setListError("");
    if (!cursor) setPage(undefined);
    try {
      const query = new URLSearchParams({ from, to });
      if (cursor) query.set("cursor", cursor);
      const result = await tripApi<Page>(user, `${path}/itinerary?${query}`, { signal: controller.signal });
      if (!controller.signal.aborted) setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (reason) {
      if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : "Could not load the itinerary.");
    } finally {
      if (!controller.signal.aborted) {
        listRequest.current = null;
        setBusy(false);
      }
    }
  }, [user, from, to, path]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      listRequest.current?.abort();
      listRequest.current = null;
    };
  }, [load, listAttempt]));

  function changeFilter(value?: string) {
    setSaved("");
    setPage(undefined);
    setUsesInitialDay(false);
    setDay(value);
  }

  function showSaved(item: ItineraryItem) {
    if (!trip) return;
    const offset = Math.floor((Date.parse(item.date) - Date.parse(trip.startDate)) / millisecondsPerDay);
    setWindowStart(shift(trip.startDate, Math.floor(offset / daysPerWindow) * daysPerWindow));
    changeFilter(item.date);
    setSaved(`Saved ${item.title} on ${tripDateRange(item.date, item.date)}.`);
    setEditor(undefined);
    setListAttempt(value => value + 1);
  }

  function confirmDelete(item: ItineraryItem) {
    if (!user || deletePending.current) return;
    Alert.alert("Remove activity?", item.title, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => {
        if (deletePending.current) return;
        deletePending.current = true;
        setRemoving(true);
        setSaved("");
        void tripApi<void>(user, `${path}/itinerary/${item.id}`, { method: "DELETE" })
          .then(() => { setSaved("Activity removed."); setListAttempt(value => value + 1); })
          .catch(reason => setListError(reason instanceof Error ? reason.message : "Could not remove the activity."))
          .finally(() => { deletePending.current = false; setRemoving(false); });
      } },
    ]);
  }

  const dates: string[] = [];
  if (start && end) {
    for (let offset = 0; Date.parse(start) + offset * millisecondsPerDay <= Date.parse(end); offset++) dates.push(shift(start, offset));
  }
  const organizer = trip?.role === "organizer";
  function goBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace({ pathname: "/trip/[id]", params: { id } });
    }
  }

  return <Screen warm account={user?.displayName} back={goBack}>
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" onPress={() => setTripAttempt(value => value + 1)} /></> : null}
    {!trip && !error && <Text style={styles.body}>Loading trip…</Text>}
    {trip && <>
      <View>
        <Text style={styles.heading}>{trip.name}</Text>
        <Text style={styles.small}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
      </View>
      <View style={styles.row}><Icon name="route" /><Text accessibilityRole="header" style={styles.title}>Itinerary</Text></View>
      {organizer && <Button label="Add activity" icon="add" onPress={() => setEditor({ day: day ?? start ?? trip.startDate })} />}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ alignItems: "center", gap: 8 }}>
        <Button label={start === trip.startDate && end === trip.endDate ? "All days" : "All shown days"} secondary selected={!day} disabled={!day} onPress={() => { setWindowStart(start); changeFilter(); }} />
        {dates.map(date => <Button key={date} label={chipDate.format(new Date(date))} secondary selected={day === date}
          disabled={day === date} onPress={() => changeFilter(date)} />)}
      </ScrollView>
      {(start !== trip.startDate || end !== trip.endDate) && <View style={styles.row}>
        {start && start > trip.startDate && <Button label="Previous days" secondary onPress={() => {
          changeFilter(); setWindowStart(shift(start, -daysPerWindow));
        }} />}
        {end && end < trip.endDate && <Button label="Next days" secondary onPress={() => {
          changeFilter(); setWindowStart(shift(end, 1));
        }} />}
      </View>}
      {saved ? <Text accessibilityLiveRegion="polite" style={styles.body}>{saved}</Text> : null}
      {listError ? <><ErrorText>{listError}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
      {busy && <Text style={styles.body}>Loading activities…</Text>}
      {page && (day ? [day] : dates).map(date => {
        const items = page.items.filter(item => item.date === date);
        if (!items.length && page.nextCursor) return null;
        return <View key={date} style={{ gap: 9 }}>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Text accessibilityRole="header" style={styles.heading}>{chipDate.format(new Date(date))}</Text>
            {organizer && <Button label="Add activity" icon="add" plain onPress={() => setEditor({ day: date })} />}
          </View>
          {!items.length && <View style={styles.card}><Text style={styles.body}>Nothing planned yet.</Text></View>}
          {items.map(item => <View key={item.id} style={styles.card}>
            <View style={styles.row}>
              <View style={styles.badge}><Text style={styles.badgeText}>{item.time ?? "Anytime"}</Text></View>
              {item.sourceIdeaId && <Text style={styles.small}>From Ideas</Text>}
            </View>
            <Text style={styles.heading}>{item.title}</Text>
            {item.location ? <Text style={styles.body}><Icon name="place" size={16} /> {item.location}</Text> : null}
            {item.notes ? <Text style={styles.body}>{item.notes}</Text> : null}
            {organizer && <View style={styles.row}>
              <Button label="Edit" secondary disabled={removing} onPress={() => setEditor({ day: date, item })} />
              <Button label="Remove" plain disabled={removing} onPress={() => confirmDelete(item)} />
            </View>}
          </View>)}
        </View>;
      })}
      {page?.nextCursor && <Button label="More activities" secondary disabled={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
      {editor && user && <ActivityEditor trip={trip} user={user} day={editor.day} item={editor.item}
        onCancel={() => setEditor(undefined)} onSaved={showSaved} />}
    </>}
  </Screen>;
}
