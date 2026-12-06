import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Pressable, Text, TextInput, View } from "react-native";
import { tripDestinations } from "../../../src/lib/trip-destinations";
import { isCalendarDate } from "../../../src/lib/trip-calendar";
import { normalizeTripInput, tripSubmissionKeyPattern, type TripInput } from "../../../src/lib/trip-input";
import { tripApi, type Trip } from "../src/api";
import { useSession } from "../src/session";
import { Button, ErrorText, Icon, Screen, palette, styles } from "../src/ui";

const fields = [
  { key: "name", label: "Trip name", placeholder: "Goa Long Weekend", limit: 100 },
  { key: "destination", label: "Destination", placeholder: "Goa, India", limit: 150 },
  { key: "startDate", label: "Start date", placeholder: "YYYY-MM-DD", limit: 10 },
  { key: "endDate", label: "End date", placeholder: "YYYY-MM-DD", limit: 10 },
  { key: "currency", label: "Currency code (required)", placeholder: "Enter currency code", limit: 3 },
] as const;

export default function NewTrip() {
  const router = useRouter();
  const { user } = useSession();
  const [values, setValues] = useState({ name: "", destination: "", startDate: "", endDate: "", currency: "" });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof TripInput, string>>>({});
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const focus = useRef<symbol | null>(null);
  const autoCurrency = useRef(false);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    focus.current = Symbol();
    const back = BackHandler.addEventListener("hardwareBackPress", () => saving.current);
    return () => {
      focus.current = null;
      back.remove();
    };
  }, []));

  async function save() {
    const submittedFrom = focus.current;
    if (!user || saving.current || !submittedFrom) return;
    const data = normalizeTripInput(values);
    setError("");
    const errors: Partial<Record<keyof TripInput, string>> = {};
    if (!data.name) errors.name = "Enter a trip name.";
    if (!data.destination) errors.destination = "Enter a destination.";
    if (!isCalendarDate(data.startDate)) errors.startDate = "Enter a start date as YYYY-MM-DD.";
    if (!isCalendarDate(data.endDate)) errors.endDate = "Enter an end date as YYYY-MM-DD.";
    else if (!errors.startDate && data.endDate < data.startDate) errors.endDate = "Use a date on or after the start date.";
    if (!/^[A-Z]{3}$/.test(data.currency)) errors.currency = "Enter a three-letter code, such as INR.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    saving.current = true;
    setBusy(true);
    try {
      const body = JSON.stringify(data);
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, body);
      const storageKey = `tripnest.tripSubmission.${user.uid}.${digest}`;
      const savedKey = await AsyncStorage.getItem(storageKey);
      const key = savedKey && tripSubmissionKeyPattern.test(savedKey) ? savedKey : randomUUID();
      if (key !== savedKey) await AsyncStorage.setItem(storageKey, key);
      const trip = await tripApi<Trip>(user, "/api/trips", {
        method: "POST", body, headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      });
      await AsyncStorage.removeItem(storageKey).catch(() => {});
      if (focus.current === submittedFrom) {
        router.replace({ pathname: "/trip/[id]", params: { id: trip.id } });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your trip. Retry with the same details.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const destinationQuery = values.destination.trim().toLowerCase();
  const suggestions = showSuggestions && destinationQuery
    ? tripDestinations.filter(([place]) => place.toLowerCase().includes(destinationQuery)).slice(0, 4)
    : [];

  function changeField(key: typeof fields[number]["key"], value: string) {
    const clearPreset = key === "destination" && autoCurrency.current;
    if (key === "currency" || clearPreset) autoCurrency.current = false;
    setValues(current => ({ ...current, ...(clearPreset ? { currency: "" } : {}), [key]: value }));
    setFieldErrors(previous => ({
      ...previous, [key]: undefined,
      ...(key === "startDate" ? { endDate: undefined } : {}),
      ...(clearPreset ? { currency: undefined } : {}),
    }));
    if (key === "destination") setShowSuggestions(true);
  }

  function selectDestination(destination: string, currency: string) {
    const usePreset = autoCurrency.current || !values.currency.trim();
    autoCurrency.current = usePreset;
    setValues(current => ({ ...current, destination, ...(usePreset ? { currency } : {}) }));
    setFieldErrors(previous => ({ ...previous, destination: undefined, ...(usePreset ? { currency: undefined } : {}) }));
    setShowSuggestions(false);
  }

  function input(field: typeof fields[number]) {
    const fieldError = fieldErrors[field.key];
    return <View key={field.key} style={{ gap: 5, flex: 1 }}>
      <Text style={styles.label}>{field.label}</Text>
      <TextInput style={styles.input} accessibilityLabel={field.label} placeholder={field.placeholder}
        placeholderTextColor={palette.muted} maxLength={field.limit} editable={!busy}
        autoCapitalize={field.key === "currency" ? "characters" : "sentences"}
        onFocus={() => setShowSuggestions(field.key === "destination")}
        value={values[field.key]} onChangeText={value => changeField(field.key, value)} />
      {fieldError ? <ErrorText>{fieldError}</ErrorText> : null}
      {field.key === "destination" && suggestions.map(([destination, currency]) =>
        <Pressable key={destination} accessibilityRole="button" accessibilityLabel={destination} disabled={busy}
          onPress={() => selectDestination(destination, currency)}
          style={[styles.row, { minHeight: 48, paddingHorizontal: 10, backgroundColor: palette.field, borderRadius: 10 }]}>
          <Icon name="place" />
          <Text style={[styles.label, { flex: 1 }]}>{destination}</Text>
          <Icon name="chevron-right" size={17} />
        </Pressable>
      )}
    </View>;
  }

  const goBack = () => router.dismissTo("/my-trips");
  return <Screen account={user?.displayName} back={goBack} backDisabled={busy} footer={<>
    {error ? <ErrorText>{error}</ErrorText> : null}
    <View style={[styles.row, { alignItems: "stretch" }]}>
      <View style={styles.rowContent}><Button label="Cancel" disabled={busy} secondary onPress={goBack} /></View>
      <View style={{ flex: 2, minWidth: 0 }}><Button label={busy ? "Creating trip…" : "Create trip"}
        icon="add-circle-outline" disabled={busy} onPress={() => void save()} /></View>
    </View>
  </>}>
    <View style={{ gap: 7 }}>
      <View style={styles.row}>
        <Icon name="luggage" size={26} />
        <Text accessibilityRole="header" style={styles.title}>Plan a new trip</Text>
      </View>
      <Text style={styles.body}>Set your destination and dates to start planning together.</Text>
    </View>
    <View style={[styles.card, { gap: 18 }]}>
      {input(fields[0])}
      {input(fields[1])}
      <View style={[styles.row, { alignItems: "flex-start", gap: 12 }]}>
        {input(fields[2])}
        {input(fields[3])}
      </View>
      <View style={{ gap: 7, padding: 12, backgroundColor: palette.pink, borderRadius: 12 }}>
        {input(fields[4])}
        <Text style={styles.small}>Currency is fixed after the trip is created.</Text>
      </View>
    </View>
  </Screen>;
}
