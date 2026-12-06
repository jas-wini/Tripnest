import { ActionCodeURL, sendSignInLinkToEmail } from "firebase/auth";
import { Platform } from "react-native";
import { inviteContinuationPath, inviteTokenPattern } from "../../../src/lib/trip-invite";
import { apiOrigin, tripApi } from "./api";
import { mobileAuth } from "./auth";

const hostingPath = "/__/auth/links";
export const nativeContinuationEndpoint = "/api/invites/native-continuation";

function browserOrigin() {
  const origin = process.env.EXPO_PUBLIC_EMAIL_LINK_ORIGIN || apiOrigin();
  if (!/^https:\/\/[^/?#@]+\/?$/.test(origin)) throw new Error("Configure the HTTPS email sign-in origin.");
  return origin.replace(/\/$/, "");
}

function hostingOrigin() {
  const project = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  return project ? `https://${project}.firebaseapp.com` : undefined;
}

export function isFirebaseHostingLink(link: string) {
  const origin = hostingOrigin();
  return Boolean(origin && link.startsWith(origin + hostingPath + "?"));
}

// Expo Router decodes query values before the screen reads them. Keep the
// Firebase wrapper's percent escapes opaque until the email screen opens.
export function encodeEmailAction(link: string) {
  return encodeURIComponent(link).replace(/~/g, "%7E").replace(/%/g, "~");
}

export function decodeEmailAction(value: string) {
  try {
    return decodeURIComponent(value.replace(/~/g, "%"));
  } catch {
    return value;
  }
}

export function isEmailAddress(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function readEmailAction(link: string) {
  if (!isFirebaseHostingLink(link)) return null;
  try {
    const action = ActionCodeURL.parseLink(link);
    if (action?.operation !== "EMAIL_SIGNIN" || action.apiKey !== process.env.EXPO_PUBLIC_FIREBASE_API_KEY) return null;
    const destination = new URL(action.continueUrl ?? "");
    if (destination.origin !== browserOrigin() || destination.pathname !== "/sign-in") return null;
    const next = destination.searchParams.get("next");
    if (next === null) return { reference: null };
    const prefix = "/continue-invite/";
    const reference = next.slice(prefix.length);
    return next.startsWith(prefix) && inviteTokenPattern.test(reference) ? { reference } : null;
  } catch {
    return null;
  }
}

export async function requestEmailLink(email: string, token?: string) {
  const origin = browserOrigin();
  const auth = mobileAuth();
  let path = "/sign-in";
  if (token) {
    const result = await tripApi<{ reference: string }>(null, nativeContinuationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, email }),
    });
    if (!inviteTokenPattern.test(result.reference)) throw new Error("Could not preserve the invite.");
    path += "?next=" + encodeURIComponent(inviteContinuationPath(result.reference));
  }
  await sendSignInLinkToEmail(auth, email, {
    url: origin + path,
    handleCodeInApp: true,
    ...(Platform.OS === "ios"
      ? { iOS: { bundleId: "com.tripnest.app" } }
      : { android: { packageName: "com.tripnest.app", installApp: false } }),
  });
}

export function emailLinkError(reason: unknown) {
  const code = (reason as { code?: string } | null)?.code;
  if (code === "auth/expired-action-code" || code === "auth/invalid-action-code") {
    return "This link has expired or was already used. Request a new sign-in link.";
  }
  if (code === "auth/invalid-email" || code === "auth/invalid-credential") {
    return "Enter the email address you used to request the link.";
  }
  if (code === "auth/too-many-requests") return "Too many requests. Wait a while and try again.";
  if (code?.startsWith("auth/")) return "Email sign-in is temporarily unavailable. Try again.";
  return reason instanceof Error ? reason.message : "Email sign-in is temporarily unavailable.";
}
