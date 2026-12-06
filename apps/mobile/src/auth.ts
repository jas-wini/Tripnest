import AsyncStorage from "@react-native-async-storage/async-storage";
import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";
import { getApps, initializeApp } from "firebase/app";
import { Platform } from "react-native";
import {
  getAuth, getReactNativePersistence, GoogleAuthProvider, initializeAuth, signInWithCredential,
} from "firebase/auth";

export function mobileAuth() {
  const existing = getApps()[0];
  if (existing) return getAuth(existing);
  const config = {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  };
  if (!config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
    throw new Error("Firebase sign-in is not configured for this build.");
  }
  return initializeAuth(initializeApp(config), { persistence: getReactNativePersistence(AsyncStorage) });
}

export async function signInWithGoogle() {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) throw new Error("Google sign-in is not configured for this build.");
  if (Platform.OS === "ios") {
    const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
    if (!iosClientId) throw new Error("Google sign-in is unavailable in this iOS build. Continue with email.");
    GoogleSignin.configure({ webClientId, iosClientId });
  } else {
    GoogleSignin.configure({ webClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
  const result = await GoogleSignin.signIn();
  if (!isSuccessResponse(result)) return;
  if (!result.data.idToken) throw new Error("Google did not return an ID token.");
  await signInWithCredential(mobileAuth(), GoogleAuthProvider.credential(result.data.idToken));
}
