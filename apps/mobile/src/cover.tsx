import { Image } from "expo-image";
import type { ImageStyle, StyleProp } from "react-native";
import { useEffect, useState } from "react";
import { tripCoverSource } from "../../../src/lib/trip-cover";
import { apiOrigin, type Trip } from "./api";
import { useSession } from "./session";
import { styles } from "./ui";

const builtInImages: Record<string, number> = {
  "/images/chapora-river.jpg": require("../assets/goa.jpg"),
  "/images/my-trips-jaipur.jpg": require("../assets/jaipur.jpg"),
  "/images/my-trips-kochi.jpg": require("../assets/kochi.jpg"),
};
const fallback = require("../assets/travel.webp");

export function TripCover({ trip, style }: { trip: Pick<Trip, "destination" | "cover"> & { id?: string }; style?: StyleProp<ImageStyle> }) {
  const { user } = useSession();
  const [remote, setRemote] = useState<{ uri: string; headers: Record<string, string> }>();
  useEffect(() => {
    setRemote(undefined);
    if (!user || !trip.id || trip.cover !== "upload") return;
    let live = true;
    void user.getIdToken().then(token => {
      if (live) setRemote({ uri: apiOrigin() + tripCoverSource(trip), headers: { Authorization: `Bearer ${token}` } });
    }).catch(() => {});
    return () => { live = false; };
  }, [trip, user]);

  return <Image source={remote ?? builtInImages[tripCoverSource(trip)] ?? fallback} cachePolicy="none"
    style={[styles.hero, style]} contentFit="cover" onError={remote ? () => setRemote(undefined) : undefined} />;
}
