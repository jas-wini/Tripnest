import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { tripApi, type TripOverview } from "../../src/api";
import { TripCover } from "../../src/cover";
import { InviteShare } from "../../src/invite-share";
import { TripSettings } from "../../src/trip-settings";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles, tripDateRange } from "../../src/ui";

const tripSections = [
  ["Itinerary", "/itinerary/[id]", "route"],
  ["Ideas", "/ideas/[id]", "lightbulb-outline"],
  ["Tasks", "/tasks/[id]", "task-alt"],
  ["Expenses", "/expenses/[id]", "payments"],
  ["Photos", "/photos/[id]", "photo-library"],
  ["People", "/people/[id]", "group"],
] as const;

const sectionPill = {
  minHeight: 44, flexShrink: 0, paddingHorizontal: 12, gap: 5,
  borderWidth: 1, borderColor: palette.edge, borderRadius: 24, backgroundColor: palette.paper,
};

export default function Overview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const [trip, setTrip] = useState<TripOverview>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!user || !id) return;
    const controller = new AbortController();
    setTrip(undefined);
    setError("");
    void tripApi<TripOverview>(user, `/api/trips/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setTrip(value); })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not open the trip.");
      });
    return () => controller.abort();
  }, [user, id, attempt]));

  return <Screen warm account={user?.displayName} back={() => router.dismissTo("/my-trips")}>
    {error && <><ErrorText>{error}</ErrorText><Button label="Retry" onPress={() => setAttempt(value => value + 1)} /></>}
    {!trip && !error && <Text style={styles.body}>Loading trip…</Text>}
    {trip && <>
      <View style={[styles.row, { alignItems: "flex-start" }]}>
        <View style={[styles.rowContent, { gap: 7 }]}>
          <Text accessibilityRole="header" style={styles.title}>{trip.name}</Text>
          <Text style={styles.body}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>{trip.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>
        {trip.role === "organizer" && user && <TripSettings trip={trip} user={user} key={trip.id}
          onSaved={updated => setTrip(current => current && { ...current, ...updated, cover: updated.cover })}
          onClosed={() => router.dismissTo("/my-trips")} />}
      </View>
      <ScrollView horizontal style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ gap: 6, alignItems: "center" }} accessibilityLabel="Trip sections">
        <View style={[styles.row, sectionPill, { backgroundColor: palette.header, borderColor: palette.header }]}>
          <Icon name="dashboard" color={palette.paper} size={15} />
          <Text style={[styles.badgeText, { color: palette.paper }]}>Overview</Text>
        </View>
        {tripSections.map(([label, pathname, icon]) => <Pressable key={pathname} accessibilityRole="button"
          style={[styles.row, sectionPill]} onPress={() => router.push({ pathname, params: { id: trip.id } })}>
          <Icon name={icon} size={15} />
          <Text style={styles.badgeText}>{label}</Text>
        </Pressable>)}
      </ScrollView>
      <View style={styles.card}>
        <View style={styles.row}>
          <Icon name="schedule" />
          <Text style={styles.label}>Next activity</Text>
        </View>
        <Text style={styles.heading}>{trip.nextActivity?.title ?? "Nothing scheduled yet"}</Text>
        {trip.nextActivity && <Text style={styles.body}>{tripDateRange(trip.nextActivity.date, trip.nextActivity.date)}{trip.nextActivity.time ? ` · ${trip.nextActivity.time}` : ""}</Text>}
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Your upcoming tasks</Text>
        {trip.upcomingTasks.length
          ? trip.upcomingTasks.map(task => <View key={task.id} style={[styles.row, { paddingTop: 9, borderTopWidth: 1, borderTopColor: palette.edge }]}>
            <Icon name="check-box-outline-blank" size={17} />
            <Text style={[styles.body, { flex: 1 }]}>{task.title}</Text>
            <View style={styles.badge}><Text style={styles.badgeText}>To do</Text></View>
          </View>)
          : <Text style={styles.body}>No open tasks assigned to you.</Text>}
        <Button label="My tasks" plain onPress={() => router.push({ pathname: "/tasks/[id]", params: { id: trip.id, view: "mine" } })} />
      </View>
      <View style={styles.card}>
        <TripCover trip={trip} />
        <Text style={styles.heading}>Trip facts &amp; details</Text>
        {[["Destination", trip.destination], ["Dates", tripDateRange(trip.startDate, trip.endDate)], ["Currency", trip.currency]].map(([label, value]) =>
          <View key={label} style={[styles.row, { justifyContent: "space-between" }]}>
            <Text style={styles.small}>{label}</Text>
            <Text style={[styles.label, { flexShrink: 1, textAlign: "right" }]}>{value}</Text>
          </View>
        )}
      </View>
      {trip.role === "organizer" && user && <InviteShare trip={trip} user={user}
        onManage={() => router.push({ pathname: "/people/[id]", params: { id: trip.id } })} />}

    </>}
  </Screen>;
}
