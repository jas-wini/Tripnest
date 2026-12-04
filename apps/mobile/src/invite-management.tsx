import { useFocusEffect } from "expo-router";
import type { User } from "firebase/auth";
import { useCallback, useRef, useState } from "react";
import { Alert, Share, Text, View } from "react-native";
import { TripApiError, tripApi, type Trip } from "./api";
import { Button, ErrorText, Icon, styles } from "./ui";

type Invite = { url: string | null; version: string; createdAt: string };
type Action = "rotate" | "revoke";

export function InviteManagement({ trip, user }: { trip: Trip; user: User }) {
  const path = `/api/trips/${trip.id}/invite`;
  const [invite, setInvite] = useState<Invite | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const request = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const focus = useRef<symbol | null>(null);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setInvite(undefined);
    setError("");
    try {
      const data = await tripApi<Invite | null>(user, path, { signal: controller.signal });
      if (!controller.signal.aborted) setInvite(data);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load the invite.");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [path, user]);

  useFocusEffect(useCallback(() => {
    focus.current = Symbol();
    void refresh();
    return () => {
      focus.current = null;
      request.current?.abort();
    };
  }, [refresh]));

  async function apply(action: Action, version: string | null) {
    if (pending.current || request.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const updated = await tripApi<Invite | undefined>(user, action === "rotate" ? `${path}/rotate` : path, {
        method: action === "rotate" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      setInvite(updated ?? null);
      setFeedback(action === "revoke" ? "Invite link revoked." : version ? "Invite link replaced." : "Invite link created.");
    } catch (reason) {
      if (reason instanceof TripApiError && reason.code === "INVITE_CHANGED") {
        await refresh();
        setFeedback("The invite changed. Review the current link before trying again.");
      } else {
        setInvite(undefined);
        setError(reason instanceof Error ? reason.message : "Could not confirm the invite change. Refresh before trying again.");
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function confirm(action: Action) {
    if (invite === undefined) return;
    const version = invite?.version ?? null;
    const label = action === "revoke" ? "Revoke link" : version ? "Replace link" : "Create link";
    const message = action === "revoke" || version ? "The current link will stop working. Existing trip members keep access."
      : "Anyone signed in with the new link can join as a traveler.";
    Alert.alert(label, message, [
      { text: "Cancel", style: "cancel" },
      { text: label, style: action === "revoke" ? "destructive" : "default", onPress: () => void apply(action, version) },
    ]);
  }

  async function share() {
    const started = focus.current;
    if (!invite?.url || pending.current || request.current || !started) return;
    const version = invite.version;
    pending.current = true;
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      const latest = await tripApi<Invite | null>(user, path);
      if (focus.current !== started) return;
      setInvite(latest);
      if (latest?.version !== version || !latest.url) {
        setFeedback("The invite changed. Review the current link before sharing.");
        return;
      }
      await Share.share({ message: latest.url, title: `Join ${trip.name} on Tripnest` });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not share the invite. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <View style={styles.card}>
    <View style={styles.row}><Icon name="person-add" /><Text accessibilityRole="header" style={styles.heading}>Invite people</Text></View>
    <Text style={styles.body}>Anyone signed in with an active link can join as a traveler.</Text>
    {invite === undefined && !error && <Text style={styles.small}>Loading invite…</Text>}
    {invite === null && <Text style={styles.small}>There’s no active invite link.</Text>}
    {invite?.url ? <Text selectable style={styles.small}>{invite.url}</Text> : null}
    {invite && !invite.url && <Text style={styles.small}>Replace this link to make it shareable.</Text>}
    {invite?.url && <Button label="Share invite link" icon="share" disabled={busy} onPress={() => void share()} />}
    {invite !== undefined && <View style={[styles.row, { flexWrap: "wrap" }]}>
      <Button label={invite ? "Replace link" : "Create link"} icon={invite ? "refresh" : "add"} secondary disabled={busy}
        onPress={() => confirm("rotate")} />
      {invite && <Button label="Revoke link" icon="link-off" plain disabled={busy} onPress={() => confirm("revoke")} />}
    </View>}
    {feedback ? <Text accessibilityLiveRegion="polite" style={styles.small}>{feedback}</Text> : null}
    {error ? <><ErrorText>{error}</ErrorText><Button label="Refresh invite" secondary disabled={busy} onPress={() => void refresh()} /></> : null}
  </View>;
}
