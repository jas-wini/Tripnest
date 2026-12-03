import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Share, Text, View } from "react-native";
import { tripApi, type Trip } from "./api";
import { Button, ErrorText, styles } from "./ui";

export function InviteShare({ trip, user }: { trip: Trip; user: User }) {
  const sharing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function shareInvite() {
    if (sharing.current) return;
    sharing.current = true;
    setBusy(true);
    setError("");
    try {
      const invite = await tripApi<{ url: string | null } | null>(user, `/api/trips/${trip.id}/invite`);
      if (!invite?.url) {
        setError("There’s no shareable link. Create a new invite from Trip People on the web.");
        return;
      }
      await Share.share({ message: invite.url, title: `Join ${trip.name} on Tripnest` });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open sharing. Try again.");
    } finally {
      sharing.current = false;
      setBusy(false);
    }
  }

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Invite people</Text>
    <Button label={busy ? "Opening share…" : "Share invite link"} icon="share" onPress={() => void shareInvite()} disabled={busy} />
    {error ? <ErrorText>{error}</ErrorText> : null}
  </View>;
}
