import Image from "next/image";
import Link from "next/link";
import { tripCoverSource, type TripCover } from "@/lib/trip-cover";
import styles from "./trip-presentation.module.css";

const dates = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function tripDates(start: string, end: string) {
  return dates.formatRange(new Date(start), new Date(end));
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
}

export function TripHeader({ name, signedIn, signInHref, expenseHistory }: {
  name?: string;
  signedIn?: boolean;
  signInHref?: string;
  expenseHistory?: boolean;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.shell}>
        <Link href="/" className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M9 11v6m6-6v6" />
              <rect x="3" y="6" width="18" height="15" rx="3.5" />
            </svg>
          </span>
          Tripnest
        </Link>
        {signedIn && <nav className={styles.accountNav} aria-label="Account navigation">
          <Link className={styles.headerLink} href="/my-trips">My Trips</Link>
          <Link className={styles.headerLink} href="/expense-history" aria-current={expenseHistory ? "page" : undefined}>Expense history</Link>
        </nav>}
        <div className={styles.account}>
          {name && <><span className={styles.avatar} aria-hidden="true">{initials(name)}</span><span>{name}</span></>}
          {signInHref && <Link className={styles.headerLink} href={signInHref}>Sign in</Link>}
        </div>
      </div>
    </header>
  );
}

export function DestinationFrame({ destination, context, id, cover }: {
  destination: string; context: "overview" | "invite"; id?: string; cover?: TripCover;
}) {
  const place = destination.split(",")[0].trim().toLowerCase();
  const goaPhoto = !cover && ["goa", "north goa"].includes(place);
  const src = goaPhoto
    ? `/images/${context === "overview" ? "overview-goa.jpg" : "join-goa.jpg"}`
    : tripCoverSource({ destination, id, cover });
  return (
    <figure className={styles.frame}>
      <div className={styles.image}>
        <Image src={src} alt="" fill unoptimized={cover === "upload"} sizes="(min-width: 800px) 440px, 90vw" />
      </div>
      <figcaption>{goaPhoto ? "Chapora River, North Goa" : destination}</figcaption>
    </figure>
  );
}
