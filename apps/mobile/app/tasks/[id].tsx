import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { Task } from "../../../../src/lib/tasks";
import { tripApi, type Trip } from "../../src/api";
import { useSession } from "../../src/session";
import { TaskEditor, type TaskEdit } from "../../src/task-editor";
import { Button, ErrorText, Icon, Screen, palette, styles, tripDateRange } from "../../src/ui";

type Page = { items: Task[]; nextCursor: string | null; progress: { total: number; done: number }; mineCount: number };
type Filter = "all" | "mine" | "todo" | "done";

export default function Tasks() {
  const { id, view } = useLocalSearchParams<{ id: string; view?: string }>();
  const router = useRouter();
  const { user } = useSession();
  const path = `/api/trips/${encodeURIComponent(id ?? "")}`;
  const [filter, setFilter] = useState<Filter>(view === "mine" ? "mine" : "all");
  const [trip, setTrip] = useState<Trip>();
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [editor, setEditor] = useState<TaskEdit>();
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (!user || !id) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const search = new URLSearchParams();
    if (filter === "mine") search.set("assignedTo", "me");
    if (filter === "todo" || filter === "done") search.set("status", filter);
    if (cursor) search.set("cursor", cursor);
    try {
      const [result, details] = await Promise.all([
        tripApi<Page>(user, `${path}/tasks?${search}`, { signal: controller.signal }),
        cursor ? undefined : tripApi<Trip>(user, path, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (details) setTrip(details);
      setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load tasks.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [filter, id, path, user]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]));

  const progress = page?.progress;
  const percent = progress?.total ? Math.round(progress.done / progress.total * 100) : 0;
  const filters: [Filter, string, number | undefined][] = [
    ["all", "All", progress?.total], ["mine", "My tasks", page?.mineCount],
    ["todo", "To do", progress ? progress.total - progress.done : undefined], ["done", "Done", progress?.done],
  ];
  const organizer = trip?.role === "organizer";

  return <Screen warm account={user?.displayName} back={() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/trip/[id]", params: { id } });
  }}>
    {trip && <View>
      <Text style={styles.heading}>{trip.name}</Text>
      <Text style={styles.small}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
    </View>}
    <View style={styles.row}><Icon name="task-alt" /><Text accessibilityRole="header" style={styles.title}>Trip Checklist</Text></View>
    {progress && <View style={styles.card}>
      <Text style={styles.label}>{progress.done} of {progress.total} done ({percent}%)</Text>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}
        style={{ height: 8, borderRadius: 4, backgroundColor: palette.pink, overflow: "hidden" }}>
        <View style={{ width: `${percent}%`, height: "100%", backgroundColor: palette.header }} />
      </View>
    </View>}
    {organizer && <Button label="New task" icon="add" onPress={() => setEditor({ kind: "create" })} />}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ alignItems: "center", gap: 8 }}>
      {filters.map(([key, label, count]) => <Button key={key} label={count === undefined ? label : `${label} (${count})`}
        secondary selected={filter === key} disabled={filter === key} onPress={() => {
          setPage(undefined);
          setFilter(key);
          setFeedback("");
        }} />)}
    </ScrollView>
    {feedback ? <Text style={styles.body} accessibilityLiveRegion="polite">{feedback}</Text> : null}
    {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
    {busy && <Text style={styles.body}>Loading tasks…</Text>}
    {page && !page.items.length && !busy && <View style={styles.card}><Text style={styles.body}>No tasks in this view.</Text></View>}
    {page?.items.map(task => {
      const canComplete = organizer || (!!user && task.assigneeId === user.uid);
      return <View key={task.id} style={styles.card}>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <Text style={[styles.heading, { flex: 1 }]}>{task.title}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>{task.status === "done" ? "Done" : "To do"}</Text></View>
        </View>
        <Text style={styles.body}><Icon name="person-outline" size={16} /> {task.assigneeId === user?.uid && user
          ? "Assigned to you" : task.assigneeId ? task.assigneeName || "Tripnest traveler" : "Unassigned"}</Text>
        {task.dueDate ? <Text style={styles.small}><Icon name="calendar-today" size={15} /> Due {tripDateRange(task.dueDate, task.dueDate)}</Text> : null}
        {task.activity && <Button label={task.activity.title} icon="place" plain onPress={() => {
          if (task.activity) router.push({ pathname: "/itinerary/[id]", params: { id, day: task.activity.date } });
        }} />}
        {task.completionNote ? <Text style={styles.body}>{task.completionNote}</Text> : null}
        {task.completedByName ? <Text style={styles.small}>Completed by {task.completedByName}</Text> : null}
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          {organizer && <Button label="Edit" icon="edit" secondary onPress={() => setEditor({ kind: "edit", task })} />}
          {canComplete && <Button label={task.status === "done" ? "Edit completion note" : "Mark done"}
            icon="check" plain onPress={() => setEditor({ kind: "complete", task })} />}
        </View>
      </View>;
    })}
    {page?.nextCursor && <Button label="More tasks" secondary disabled={busy} onPress={() => void load(page.nextCursor ?? undefined)} />}
    {editor && trip && user && <TaskEditor trip={trip} user={user} edit={editor} onCancel={() => setEditor(undefined)} onSaved={task => {
      setFeedback(editor.kind === "complete" ? `Saved completion for ${task.title}.` : `Saved ${task.title}.`);
      setEditor(undefined);
      void load();
    }} />}
  </Screen>;
}
