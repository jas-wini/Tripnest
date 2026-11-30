import Image from "next/image";
import Link from "next/link";
import styles from "./home.module.css";

const steps = [
  {
    title: "Set a destination and dates",
    description: "Lock in your weekend window and give your shared getaway a home.",
  },
  {
    title: "Invite friends to suggest and vote",
    description: "Share a private link so everyone can drop spots and vote on favorite ideas.",
  },
  {
    title: "Follow the shared itinerary",
    description: "Keep scheduled activities, meet-up times, and assignments in sync.",
  },
];

export default function Home() {
  return (
    <div className={styles.home}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <div className={styles.wordmark}>
            <span className={styles.suitcase}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
                <rect fill="#fbf7f0" x="3" y="6" width="18" height="15" rx="3.5" />
                <path d="M8.5 13.5c1 1.6 2.2 2.3 3.5 2.3s2.5-.7 3.5-2.3" />
                <circle cx="8" cy="11" r=".75" fill="currentColor" stroke="none" />
                <circle cx="16" cy="11" r=".75" fill="currentColor" stroke="none" />
              </svg>
            </span>
            Tripnest
          </div>
          <Link href="/sign-in" className={styles.signIn}>Sign in</Link>
        </div>
      </header>

      <main className={styles.content}>
        <section className={styles.hero} aria-labelledby="home-title">
          <div>
            <p className={styles.eyebrow}>A collaborative travel notebook</p>
            <h1 id="home-title">A little planning.<br /><span>A whole trip together.</span></h1>
            <p className={styles.intro}>Pick your dates, invite your people, and keep the itinerary, tasks, expenses, and photos in one place.</p>
            <Link href="/trips/new" className={styles.plan} prefetch={false}>
              Plan a trip
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 5l7 7-7 7m7-7H3" />
              </svg>
            </Link>
            <p className={styles.invite}>Joining friends? <strong>Open the invite link they sent you.</strong></p>
          </div>

          <div className={styles.scrapbook}>
            <figure className={styles.photo}>
              <Image
                src="/images/chapora-river.jpg"
                alt="Two colorful kayaks on the Chapora River bank under palms"
                width={512}
                height={382}
                sizes="(min-width: 1024px) 400px, (min-width: 640px) 430px, 82vw"
                preload
              />
              <figcaption>
                <strong>Chapora River, North Goa</strong>
                <span>Morning light on the estuary</span>
              </figcaption>
            </figure>
            <aside className={styles.note} aria-label="Sample itinerary">
              <div className={styles.noteHeader}><strong>Sample trip</strong><span>Dec 2026</span></div>
              <h2>Goa long weekend</h2>
              <p>Coastal retreat &amp; backwaters</p>
              <div className={styles.activity}>
                <strong>Kayaking at Chapora</strong>
                <time>Saturday · 9 AM</time>
                <span>Estuary jetty meet-up</span>
              </div>
              <p className={styles.travelers}>✓ 4 travelers confirmed</p>
            </aside>
          </div>
        </section>

        <section className={styles.how} aria-labelledby="how-title">
          <div className={styles.howHeader}>
            <h2 id="how-title">How it works</h2>
            <p>Three simple steps to departure day</p>
          </div>
          <ol className={styles.steps}>
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className={styles.stepNumber} aria-hidden="true">0{index + 1}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className={styles.footer}>
        <span><strong>Tripnest</strong> · Tactile group trip notebooks</span>
        <span>© 2026 Tripnest</span>
      </footer>
    </div>
  );
}
