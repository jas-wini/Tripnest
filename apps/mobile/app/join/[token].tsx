import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { inviteTokenPattern } from "../../../../src/lib/trip-invite";
import { TripApiError, tripApi, type Trip } from "../../src/api";
import { signInWithGoogle } from "../../src/auth";
import { TripCover } from "../../src/cover";
import { useSession } from "../../src/session";
import { Button, ErrorText, Screen, styles, tripDateRange } from "../../src/ui";

type Preview = {
  tripId: string; name: string; destination: string; startDate: string; endDate: string;
  organizer?: string; memberCount: number; alreadyJoined: boolean;
};

const json = { "Content-Type": "application/json" };

export default function JoinTrip() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const { user } = useSession();
  const [preview, setPreview] = useState<Preview>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [actionError, setActionError] = useState("");
  const submitting = useRef(false);
  const focused = useRef<AbortController | null>(null);
  const valid = typeof token === "string" && inviteTokenPattern.test(token);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    focused.current = controller;
    setPreview(undefined);
    setPreviewError("");
    setUnavailable(!valid);
    if (valid) {
      setLoading(true);
      void tripApi<Preview>(user, "/api/invites/preview", {
        method: "POST", headers: json, body: JSON.stringify({ token }), signal: controller.signal,
      }).then(data => {
        if (controller.signal.aborted) return;
        if (data.alreadyJoined && user) {
          router.replace({ pathname: "/trip/[id]", params: { id: data.tripId } });
        } else {
          setPreview(data);
        }
      }).catch(error => {
        if (controller.signal.aborted) return;
        setUnavailable(error instanceof TripApiError && error.status === 410);
        setPreviewError(error instanceof Error ? error.message : "Could not load the invite.");
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    } else {
      setLoading(false);
      setPreviewError("This invite link is invalid. Ask the organizer for a fresh link.");
    }
    return () => {
      controller.abort();
      focused.current = null;
    };
  }, [attempt, router, token, user, valid]));

  async function proceed() {
    const signal = focused.current?.signal;
    if (!preview || submitting.current || !signal || signal.aborted) return;
    submitting.current = true;
    setBusy(true);
    setActionError("");
    try {
      if (!user) {
        await signInWithGoogle();
        return;
      }
      const trip = await tripApi<Trip>(user, "/api/invites/redeem", {
        method: "POST", headers: json, body: JSON.stringify({ token }), signal,
      });
      if (!signal.aborted) router.replace({ pathname: "/trip/[id]", params: { id: trip.id } });
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : "Could not continue. Try again.";
      if (error instanceof TripApiError && error.status === 410) {
        setPreview(undefined);
        setUnavailable(true);
        setPreviewError(message);
      } else {
        setActionError(message);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const exit = () => router.dismissTo(user ? "/my-trips" : "/");

  return <Screen warm account={user?.displayName} backDisabled={busy}
    back={exit}>
    <View style={styles.badge}><Text style={styles.badgeText}>Shared trip invite</Text></View>
    {loading && <Text style={styles.body}>Loading invite…</Text>}
    {previewError ? <View style={styles.card}>
      <ErrorText>{previewError}</ErrorText>
      {unavailable
        ? <Button label={user ? "Back to My Trips" : "Back to sign in"} onPress={exit} />
        : <Button label="Retry" onPress={() => setAttempt(value => value + 1)} secondary />}
    </View> : null}
    {preview && <View style={styles.card}>
      <TripCover trip={preview} />
      {preview.organizer ? <Text style={styles.small}>Organized by {preview.organizer}</Text> : null}
      <Text accessibilityRole="header" style={styles.title}>You’re invited to {preview.name}</Text>
      <Text style={styles.body}>{preview.destination} · {tripDateRange(preview.startDate, preview.endDate)}</Text>
      <Text style={styles.small}>{preview.memberCount} {preview.memberCount === 1 ? "member" : "members"} already joined</Text>
      {actionError ? <ErrorText>{actionError}</ErrorText> : null}
      <Button label={busy ? "Please wait…" : user ? "Join trip" : "Sign in with Google to join"}
        onPress={() => void proceed()} disabled={busy || loading} />
      {!user && <Button secondary label="Sign in with email to join" disabled={busy || loading}
        onPress={() => router.push({ pathname: "/email-sign-in", params: { invite: token, tripName: preview.name } })} />}
    </View>}
  </Screen>;
}
