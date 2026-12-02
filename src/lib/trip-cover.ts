export const tripCovers = {
  travel: { label: "Road trip", file: "my-trips-default.webp" },
  goa: { label: "Goa river", file: "chapora-river.jpg" },
  jaipur: { label: "Jaipur", file: "my-trips-jaipur.jpg" },
  kochi: { label: "Kochi", file: "my-trips-kochi.jpg" },
} as const;

export type BuiltInTripCover = keyof typeof tripCovers;
export type TripCover = BuiltInTripCover | "upload";
export type TripCoverInput = BuiltInTripCover | { image: string } | null;
export const maxTripCoverBytes = 2 * 1024 * 1024;
export const tripCoverTypes = ["image/jpeg", "image/png", "image/webp"];

export function tripCoverSource(trip: { id?: string; destination: string; cover?: TripCover }) {
  if (trip.cover === "upload" && trip.id) return `/api/trips/${trip.id}/cover`;
  const place = trip.destination.split(",")[0].trim().toLowerCase();
  const automatic = ["goa", "north goa", "south goa"].includes(place) ? "goa" : place;
  const choice = trip.cover && trip.cover !== "upload" ? trip.cover : automatic;
  const asset = Object.hasOwn(tripCovers, choice) ? tripCovers[choice as BuiltInTripCover] : tripCovers.travel;
  return `/images/${asset.file}`;
}
