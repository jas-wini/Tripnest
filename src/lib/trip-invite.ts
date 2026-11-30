export const inviteTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function invitePath(token: string) {
  return `/join/${token}`;
}

export function inviteContinuationPath(reference: string) {
  return `/continue-invite/${reference}`;
}
