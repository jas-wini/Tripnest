import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import type { Idea } from "../../../../src/lib/ideas";
import { minorAmount } from "../../../../src/lib/money";
import { ActivityEditor } from "../../src/activity-editor";
import { tripApi, type Trip } from "../../src/api";
import { IdeaEditor } from "../../src/idea-editor";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, styles, tripDateRange } from "../../src/ui";

type Page = { items: Idea[]; nextCursor: string | null };
type Vote = Pick<Idea, "voteCount" | "votedByMe"> & { ideaId: string };

export default function Ideas() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const path = `/api/trips/${encodeURIComponent(id ?? "")}`;
  const [trip, setTrip] = useState<Trip>();
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [posting, setPosting] = useState(false);
  const [scheduling, setScheduling] = useState<Idea>();
  const request = useRef<AbortController | null>(null);
  const focus = useRef<AbortController | null>(null);
  const votePending = useRef(false);

  const load = useCallback(async (cursor?: string) => {
    if (!user || !id || !focus.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const [result, details] = await Promise.all([
        tripApi<Page>(user, `${path}/ideas${query}`, { signal: controller.signal }),
        cursor ? undefined : tripApi<Trip>(user, path, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (details) setTrip(details);
      setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load trip ideas.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [id, path, user]);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    focus.current = controller;
    void load();
    return () => {
      controller.abort();
      focus.current = null;
      request.current?.abort();
      request.current = null;
    };
  }, [load]));

  async function vote(idea: Idea) {
    if (!user || request.current || votePending.current || !focus.current) return;
    const { signal } = focus.current;
    votePending.current = true;
    setVoting(true);
    setActionError("");
    try {
      const tally = await tripApi<Vote>(user, `${path}/ideas/${idea.id}/vote`, {
        method: idea.votedByMe ? "DELETE" : "PUT", signal,
      });
      if (!signal.aborted) setPage(previous => previous && ({
        ...previous, items: previous.items.map(row => row.id === tally.ideaId
          ? { ...row, voteCount: tally.voteCount, votedByMe: tally.votedByMe }
          : row),
      }));
    } catch (reason) {
      if (!signal.aborted) setActionError(reason instanceof Error ? reason.message : "Could not update your vote.");
    } finally {
      votePending.current = false;
      setVoting(false);
    }
  }

  function openDay(day: string) {
    router.push({ pathname: "/itinerary/[id]", params: { id, day } });
  }

  return <Screen warm account={user?.displayName} back={() => router.dismissTo({ pathname: "/trip/[id]", params: { id } })}>
    {trip && <View>
      <Text style={styles.heading}>{trip.name}</Text>
      <Text style={styles.small}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
    </View>}
    <View style={styles.row}><Icon name="lightbulb-outline" /><Text accessibilityRole="header" style={styles.title}>Ideas Wishlist</Text></View>
    <Text style={styles.body}>Suggest activities, meals, and places to visit.</Text>
    {trip && <Button label="Suggest an idea" icon="add-circle-outline" onPress={() => { setStatus(""); setPosting(true); }} />}
    <View style={styles.card}>
      <View style={styles.row}><Icon name="thumb-up" /><Text style={styles.heading}>Group voting</Text></View>
      <Text style={styles.body}>Each member can vote once per idea. The organizer decides what goes on the itinerary.</Text>
    </View>
    {status ? <Text style={styles.body} accessibilityLiveRegion="polite">{status}</Text> : null}
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary disabled={voting} onPress={() => void load()} /></> : null}
    {actionError ? <ErrorText>{actionError}</ErrorText> : null}
    {busy && <Text style={styles.body}>Loading ideas…</Text>}
    {page && !page.items.length && !busy && <View style={styles.card}><Text style={styles.body}>No ideas yet.</Text></View>}
    {page?.items.map(idea => <View key={idea.id} style={styles.card}>
      {idea.scheduled && <View style={styles.badge}>
        <Text style={styles.badgeText}>Scheduled for {tripDateRange(idea.scheduled.date, idea.scheduled.date)}</Text>
      </View>}
      {trip && idea.estimatedCostMinor !== undefined && <Text style={styles.small}>Est. {minorAmount(idea.estimatedCostMinor, trip.currency)}</Text>}
      <Text style={styles.heading}>{idea.title}</Text>
      {idea.location ? <Text style={styles.body}><Icon name="place" size={16} /> {idea.location}</Text> : null}
      {idea.notes ? <Text style={styles.body}>{idea.notes}</Text> : null}
      {idea.bookingUrl ? <Button label="Open booking link" plain icon="link" onPress={() => {
        if (idea.bookingUrl) void Linking.openURL(idea.bookingUrl).catch(() => setActionError("Could not open the booking link."));
      }} /> : null}
      <Text style={styles.small}>Suggested by {idea.authorName || "Tripnest traveler"}</Text>
      <Button label={idea.votedByMe ? `Withdraw vote · ${idea.voteCount}` : `Vote · ${idea.voteCount}`}
        icon={idea.votedByMe ? "check-circle" : "thumb-up"} selected={idea.votedByMe} disabled={busy || voting}
        secondary onPress={() => void vote(idea)} />
      {idea.scheduled ? <Button label="View in itinerary" icon="event-available" plain onPress={() => { if (idea.scheduled) openDay(idea.scheduled.date); }} />
        : trip?.role === "organizer" && <Button label="Schedule" icon="event" plain onPress={() => setScheduling(idea)} />}
    </View>)}
    {page?.nextCursor && <Button label="More ideas" secondary disabled={busy || voting} onPress={() => void load(page.nextCursor ?? undefined)} />}
    {posting && trip && user && <IdeaEditor trip={trip} user={user} onCancel={() => setPosting(false)} onSaved={() => {
      setPosting(false);
      setStatus("Idea posted.");
      void load();
    }} />}
    {scheduling && trip && user && <ActivityEditor trip={trip} user={user} idea={scheduling} day={trip.startDate}
      onCancel={() => setScheduling(undefined)} onSaved={item => {
        setScheduling(undefined);
        openDay(item.date);
      }} />}
  </Screen>;
}
