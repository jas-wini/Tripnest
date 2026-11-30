export const newTripPath = "/trips/new";

export function signInPath(destination: string | null = null) {
  if (destination !== newTripPath) return "/sign-in";
  return "/sign-in?" + new URLSearchParams({ next: newTripPath });
}

export function afterSignIn(search: string) {
  return new URLSearchParams(search).get("next") === newTripPath ? newTripPath : "/my-trips";
}
