import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SignInForm } from "./sign-in-form";
import styles from "./sign-in.module.css";

export const metadata: Metadata = {
  title: "Sign in to Tripnest",
  referrer: "strict-origin",
};

export default function SignInPage() {
  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <Link className={styles.brand} href="/">
            <span className={styles.mark}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2h4a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8a2 2 0 0 1 2-2h4V4zm2 2h4V4h-4v2zm-1 9a1 1 0 0 0 1 1h4a1 1 0 1 0 0-2h-4a1 1 0 0 0-1 1zm-1-3a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zm8 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z" />
              </svg>
            </span>
            Tripnest
          </Link>
          <Link className={styles.back} href="/" aria-label="Back to home">
            <span aria-hidden="true">←</span> Back<span className={styles.backDetail}> to home</span>
          </Link>
        </div>
      </header>
      <main className={styles.layout}>
        <SignInForm />
        <figure className={styles.photo}>
          <picture>
            <source media="(max-width: 767px)" srcSet="/images/sign-in-goa-mobile.jpg" />
            <Image src="/images/sign-in-goa.jpg" alt="Two kayaks on the Chapora River bank in Goa" width={512} height={382} unoptimized />
          </picture>
          <figcaption><strong>Chapora River, North Goa</strong><span>Goa, India</span></figcaption>
        </figure>
      </main>
    </div>
  );
}
