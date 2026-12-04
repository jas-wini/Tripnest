import { isFirebaseHostingLink } from "../src/email-auth";

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  // Expo Router decodes the query and useLocalSearchParams decodes its value again.
  if (isFirebaseHostingLink(path)) return "/email-sign-in?action=" + encodeURIComponent(encodeURIComponent(path));
  return path;
}
