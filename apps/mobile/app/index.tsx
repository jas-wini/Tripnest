import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { signInWithGoogle } from "../src/auth";
import { useSession } from "../src/session";
import { Button, ErrorText, Screen, styles } from "../src/ui";

export default function SignIn() {
  const router = useRouter();
  const { error: setupError } = useSession();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setError("");
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <Screen warm>
    <Image source={require("../assets/sign-in.jpg")} style={[styles.hero, { height: 150, aspectRatio: undefined }]} />
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Sign in to Tripnest</Text>
      <Text style={styles.body}>Plan trips together with itinerary, tasks, expenses, and photos in one place.</Text>
      <Button secondary label={busy ? "Signing in…" : "Continue with Google"} onPress={() => void signIn()} disabled={busy || Boolean(setupError)} />
      <Button label="Continue with email" onPress={() => router.push("/email-sign-in")} disabled={busy || Boolean(setupError)} />
      {(setupError || error) && <ErrorText>{setupError || error}</ErrorText>}
    </View>
  </Screen>;
}
