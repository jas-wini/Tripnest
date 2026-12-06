import { encodeEmailAction, isFirebaseHostingLink } from "../src/email-auth";

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (isFirebaseHostingLink(path)) return "/email-sign-in?encodedAction=" + encodeEmailAction(path);
  return path;
}
