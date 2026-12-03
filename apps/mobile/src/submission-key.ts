import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { tripSubmissionKeyPattern } from "../../../src/lib/trip-input";

export async function pendingSubmissionKey(scope: string, body: string) {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, body);
  const storageKey = `${scope}.${digest}`;
  const previous = await AsyncStorage.getItem(storageKey);
  const key = previous && tripSubmissionKeyPattern.test(previous) ? previous : randomUUID();
  if (key !== previous) await AsyncStorage.setItem(storageKey, key);
  return { key, clear: () => AsyncStorage.removeItem(storageKey).catch(() => {}) };
}
