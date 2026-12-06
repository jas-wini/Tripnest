import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { signInWithEmailLink, type User } from "firebase/auth";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Text, TextInput, View } from "react-native";
import { inviteTokenPattern } from "../../../src/lib/trip-invite";
import { tripApi, TripApiError } from "../src/api";
import { mobileAuth } from "../src/auth";
import { decodeEmailAction, emailLinkError, isEmailAddress, nativeContinuationEndpoint, readEmailAction, requestEmailLink } from "../src/email-auth";
import { useSession } from "../src/session";
import { Button, ErrorText, Screen, styles } from "../src/ui";

export default function EmailSignInRoute() {
  const { action: legacyAction, encodedAction, invite, tripName } = useLocalSearchParams<{
    action?: string; encodedAction?: string; invite?: string; tripName?: string;
  }>();
  const action = typeof encodedAction === "string" ? decodeEmailAction(encodedAction) : legacyAction;
  return <EmailSignIn key={action ?? invite ?? "request"} action={action} invite={invite} tripName={invite && typeof tripName === "string" ? tripName.slice(0, 100) : undefined} />;
}

function EmailSignIn({ action, invite, tripName }: { action?: string; invite?: string; tripName?: string }) {
  const router = useRouter();
  const { user } = useSession();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resolving, setResolving] = useState(false);
  const [finished, setFinished] = useState(false);
  const [myTripsUserId, setMyTripsUserId] = useState<string>();
  const pending = useRef(false);
  const redeemedUser = useRef<User | null>(null);
  const focused = useRef(false);
  const destination = typeof action === "string" ? readEmailAction(action) : null;
  const badLink = Boolean((action && !destination) || (invite && !inviteTokenPattern.test(invite)));

  useFocusEffect(useCallback(() => {
    focused.current = true;
    const back = BackHandler.addEventListener("hardwareBackPress", () => pending.current);
    return () => {
      focused.current = false;
      setMyTripsUserId(undefined);
      back.remove();
    };
  }, []));

  useEffect(() => {
    if (!focused.current || !myTripsUserId || user?.uid !== myTripsUserId) return;
    setMyTripsUserId(undefined);
    router.replace("/my-trips");
  }, [myTripsUserId, router, user?.uid]);

  async function submit() {
    if (pending.current || myTripsUserId || badLink || finished) return;
    const address = email.trim();
    if (!redeemedUser.current && !isEmailAddress(address)) {
      setError("Enter a valid email address.");
      return;
    }

    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!action) {
        await requestEmailLink(address, invite);
        setSent(true);
      } else if (destination) {
        if (!redeemedUser.current) {
          redeemedUser.current = (await signInWithEmailLink(mobileAuth(), address, action)).user;
          setResolving(true);
        }
        const reference = destination.reference;
        if (reference) {
          const { token } = await tripApi<{ token: string }>(
            redeemedUser.current, nativeContinuationEndpoint + "?reference=" + encodeURIComponent(reference),
          );
          if (!inviteTokenPattern.test(token)) throw new Error("Could not open the invite. Try again.");
          if (focused.current) router.replace({ pathname: "/join/[token]", params: { token } });
        } else if (focused.current) {
          setMyTripsUserId(redeemedUser.current.uid);
        }
      }
    } catch (reason) {
      if (reason instanceof TripApiError && [403, 410].includes(reason.status) && redeemedUser.current) {
        setFinished(true);
      }
      setError(emailLinkError(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function back() {
    if (pending.current) return;
    if (!action && router.canGoBack()) router.back();
    else router.dismissTo(user ? "/my-trips" : "/");
  }

  return <Screen warm back={back} backDisabled={busy}>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>{action ? "Finish signing in" : sent ? "Check your email" : "Sign in with email"}</Text>
      {tripName && !badLink ? <Text style={styles.heading}>{tripName}</Text> : null}
      {badLink ? <ErrorText>This sign-in link is invalid. Request a new link from Tripnest.</ErrorText> : null}
      {!badLink && !finished && (sent
        ? <>
          <Text style={styles.body}>Open the sign-in link we sent to {email.trim()} on this device.</Text>
          <Button secondary label="Use a different email" onPress={() => { setSent(false); setEmail(""); }} />
        </>
        : <>
          {!resolving && <>
            <Text style={styles.body}>{action
              ? user ? "Confirm the email address to sign in with this link and switch accounts if needed."
                : "Enter the email address you used to request this link."
              : "We’ll send you a link to sign in."}</Text>
            <Text style={styles.small}>Email address</Text>
            <TextInput accessibilityLabel="Email address" style={styles.input} autoCapitalize="none"
              autoComplete="email" keyboardType="email-address" autoCorrect={false} editable={!busy}
              value={email} onChangeText={setEmail} onSubmitEditing={() => void submit()} />
          </>}
          <Button label={busy || myTripsUserId ? "Please wait…" : resolving ? "Retry opening invite" : action ? "Confirm and sign in" : "Send sign-in link"}
            disabled={busy || Boolean(myTripsUserId)} onPress={() => void submit()} />
        </>)}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {finished && <Text style={styles.body}>If you still have the original trip invite, reopen it to start again.</Text>}
    </View>
  </Screen>;
}
