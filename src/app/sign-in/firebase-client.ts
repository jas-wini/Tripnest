import { getApps, initializeApp } from "firebase/app";
import {
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  signOut,
  type UserCredential,
} from "firebase/auth";

export function getClientAuth() {
  const existing = getApps().find((app) => app.name === "tripnest-web");
  if (existing) return getAuth(existing);

  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  if (!config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
    throw new Error("Firebase sign-in is not configured.");
  }

  return initializeAuth(initializeApp(config, "tripnest-web"), {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
}

export async function createSession({ user }: UserCredential) {
  try {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: await user.getIdToken() }),
    });
    if (!response.ok) throw new Error("Could not start the session.");
  } finally {
    await signOut(getClientAuth());
  }
}
