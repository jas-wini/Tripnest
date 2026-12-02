export const newTripPath = "/trips/new";

function allowedDestination(destination: string | null): destination is string {
  return destination === newTripPath || destination === "/expense-history" || (
    destination !== null && (/^\/(?:trips\/[0-9a-f]{24}(?:\/(?:itinerary|ideas|tasks|people|photos|expenses(?:\/group)?))?|(?:join|continue-invite)\/[A-Za-z0-9_-]{43})$/i.test(destination) ||
      /^\/trips\/[0-9a-f]{24}\/expenses(?:\/group)?\?expense=[0-9a-f]{24}$/i.test(destination))
  );
}

export function signInPath(destination: string | null = null) {
  if (!allowedDestination(destination)) return "/sign-in";
  return "/sign-in?" + new URLSearchParams({ next: destination });
}

export function afterSignIn(search: string) {
  const destination = new URLSearchParams(search).get("next");
  return allowedDestination(destination) ? destination : "/my-trips";
}
