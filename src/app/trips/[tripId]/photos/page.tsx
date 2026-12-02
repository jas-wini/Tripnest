import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signInPath } from "@/app/sign-in/return-path";
import { getSessionUser } from "@/server/auth";
import { photoStorageAvailable } from "@/server/photo-storage";
import { listPhotos, PhotoProblem } from "@/server/photos";
import { getTripForMember } from "@/server/trips";
import { TripHeader, tripDates } from "../../trip-presentation";
import shell from "../../trip-presentation.module.css";
import { PhotoAlbum } from "./photo-album";

export const metadata = { title: "Trip Photos | Tripnest" };

export default async function TripPhotos({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(tripId)) notFound();
  const user = await getSessionUser();
  const root = `/trips/${tripId}`;
  if (!user) redirect(signInPath(`${root}/photos`));
  const trip = await getTripForMember(user.uid, tripId);
  if (!trip) notFound();
  const photos = await listPhotos(user.uid, tripId, 24).catch(error => {
    if (error instanceof PhotoProblem && error.status === 404) notFound();
    return null;
  });
  const name = user.name || user.email?.split("@")[0] || "Tripnest traveler";
  return <div className={shell.screen}>
    <TripHeader name={name} signedIn />
    <main className={`${shell.shell} ${shell.overview}`}>
      <header className={shell.tripHero}>
        <div className={shell.tripTitle}><h1>{trip.name}</h1><span className={shell.role}>{trip.role === "organizer" ? "Organizer" : "Traveler"}</span></div>
        <ul className={shell.metadata}><li>{trip.destination}</li><li>{tripDates(trip.startDate, trip.endDate)}</li><li>{trip.currency}</li></ul>
        <nav className={shell.sections} aria-label="Trip sections">
          <Link href={root}>Overview</Link><Link href={`${root}/ideas`}>Ideas</Link>
          <Link href={`${root}/itinerary`}>Itinerary</Link><Link href={`${root}/tasks`}>Tasks</Link>
          <Link href={`${root}/expenses`}>Expenses</Link><Link href={`${root}/photos`} aria-current="page">Photos</Link>
          <Link href={`${root}/people`}>People</Link>
        </nav>
      </header>
      {photos ? <PhotoAlbum tripId={trip.id} initial={photos} canUpload={photoStorageAvailable()} /> :
        <p className={shell.panel} role="status">Photos are temporarily unavailable. <Link href={`${root}/photos`}>Try again</Link></p>}
    </main>
  </div>;
}
