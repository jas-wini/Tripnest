import { DMSans_400Regular } from "@expo-google-fonts/dm-sans";
import { NunitoSans_800ExtraBold } from "@expo-google-fonts/nunito-sans";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { ReportShareProvider } from "../src/expense-report";
import { SessionProvider, useSession } from "../src/session";
import { Loading } from "../src/ui";

function Routes() {
  const { user, loading } = useSession();
  const [fontsLoaded, fontError] = useFonts({ DMSans: DMSans_400Regular, NunitoBold: NunitoSans_800ExtraBold });
  if (loading || (!fontsLoaded && !fontError)) return <Loading />;
  return <Stack screenOptions={{ headerShown: false }}>
    <Stack.Protected guard={!user}><Stack.Screen name="index" /></Stack.Protected>
    <Stack.Protected guard={Boolean(user)}>
      <Stack.Screen name="my-trips" />
      <Stack.Screen name="new-trip" />
      <Stack.Screen name="trip/[id]" />
      <Stack.Screen name="itinerary/[id]" />
      <Stack.Screen name="ideas/[id]" />
      <Stack.Screen name="tasks/[id]" />
      <Stack.Screen name="photos/[id]" />
      <Stack.Screen name="people/[id]" />
      <Stack.Screen name="expenses/[id]" />
      <Stack.Screen name="expense-history" />
    </Stack.Protected>
    <Stack.Screen name="join/[token]" />
    <Stack.Screen name="email-sign-in" />
  </Stack>;
}

export default function Layout() {
  return <SessionProvider><ReportShareProvider><Routes /></ReportShareProvider></SessionProvider>;
}
