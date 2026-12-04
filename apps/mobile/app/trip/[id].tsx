import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { tripApi, type TripOverview } from "../../src/api";
import { TripCover } from "../../src/cover";
import { InviteShare } from "../../src/invite-share";
import { TripSettings } from "../../src/trip-settings";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles, tripDateRange } from "../../src/ui";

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
      <View style={{ gap: 7 }}>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          <Text accessibilityRole="header" style={styles.title}>{trip.name}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>{trip.role === "organizer" ? "Organizer" : "Traveler"}</Text></View>
        </View>
        <Text style={styles.body}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
      </View>
      <Button label="Ideas" icon="lightbulb-outline" secondary onPress={() => router.push({ pathname: "/ideas/[id]", params: { id: trip.id } })} />
      <Button label="Itinerary" icon="route" secondary onPress={() => router.push({ pathname: "/itinerary/[id]", params: { id: trip.id } })} />
      <Button label="Tasks" icon="task-alt" secondary onPress={() => router.push({ pathname: "/tasks/[id]", params: { id: trip.id } })} />
      <Button label="Expenses" icon="payments" secondary onPress={() => router.push({ pathname: "/expenses/[id]", params: { id: trip.id } })} />
      <Button label="Photos" icon="photo-library" secondary onPress={() => router.push({ pathname: "/photos/[id]", params: { id: trip.id } })} />
      <Button label="People" icon="group" secondary onPress={() => router.push({ pathname: "/people/[id]", params: { id: trip.id } })} />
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
      {trip.role === "organizer" && user && <TripSettings trip={trip} user={user} key={trip.id}
        onSaved={updated => setTrip(current => current && { ...current, ...updated, cover: updated.cover })}
        onClosed={() => router.dismissTo("/my-trips")} />}
    </>}
  </Screen>;
}
