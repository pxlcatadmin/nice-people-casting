import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AGENCY_INSTAGRAM } from "./ShortlistStates";

/** A casting as the public and private castings pages list it. */
export interface ListedCasting {
  id: string;
  title: string;
  slug: string;
  description: string;
  shoot_date: string | null;
}

/**
 * Soonest shoot first; castings without a date (like "Become a model") after
 * them, in the order given (newest first).
 */
export function sortByShootDate<T extends { shoot_date: string | null }>(castings: T[]): T[] {
  return castings
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const da = a.c.shoot_date;
      const db = b.c.shoot_date;
      if (da && db && da !== db) return da < db ? -1 : 1;
      if (da && !db) return -1;
      if (!da && db) return 1;
      return a.i - b.i;
    })
    .map(({ c }) => c);
}

function formatShootDate(date: string) {
  return new Date(date + "T00:00:00").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Page frame shared by /castings and /castings/private. */
export function CastingsPage({
  heading,
  summary,
  headerAside,
  footerAside,
  children,
}: {
  heading: string;
  summary: string;
  headerAside: ReactNode;
  footerAside: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="border-b border-nice-border">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between gap-4 px-5">
          <Link href="/" className="-m-1 flex items-center rounded-md p-1">
            <Image src="/nice-people-logo.png" alt="Nice People" width={72} height={32} unoptimized priority />
          </Link>
          {headerAside}
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-5 py-7">
        <div className="mb-5">
          <h1 className="text-xl font-semibold text-nice-black">{heading}</h1>
          <p className="mt-1 text-[13px] text-neutral-500">{summary}</p>
        </div>
        {children}
      </main>

      <footer className="mt-8 border-t border-nice-border">
        <div className="mx-auto flex min-h-14 max-w-2xl items-center justify-between gap-4 px-5 py-1 text-xs text-neutral-500">
          <p>Nice People · Talent &amp; casting</p>
          {footerAside}
        </div>
      </footer>
    </div>
  );
}

/** "@nicepeopleau", with a 44px tall tap area. */
export function InstagramLink({ className = "" }: { className?: string }) {
  return (
    <a
      href={AGENCY_INSTAGRAM}
      target="_blank"
      rel="noopener noreferrer"
      className={`-mx-2 inline-flex min-h-11 items-center px-2 text-xs text-neutral-500 transition-colors hover:text-nice-black ${className}`}
    >
      @nicepeopleau
    </a>
  );
}

export function CastingCards({ castings }: { castings: ListedCasting[] }) {
  return (
    <ul className="space-y-2">
      {castings.map((c) => (
        <li key={c.id}>
          <Link
            href={`/${c.slug}`}
            className="group flex items-center gap-3 rounded-xl border border-nice-border px-4 py-3.5 transition-colors hover:border-neutral-400"
          >
            <div className="min-w-0 flex-1">
              {c.shoot_date && (
                <p className="mb-1 text-xs text-neutral-500">Shoot {formatShootDate(c.shoot_date)}</p>
              )}
              {/* A very long word wraps inside the card instead of widening the page. */}
              <h2 className="mb-0.5 break-words text-sm font-semibold leading-tight text-nice-black">{c.title}</h2>
              {c.description && (
                <p className="line-clamp-2 text-[13px] leading-snug text-neutral-500">{c.description}</p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-nice-black">
              <span className="hidden sm:inline">Apply</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="transition-transform group-hover:translate-x-0.5"
              >
                <path d="M5 12h14M13 5l7 7-7 7" />
              </svg>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
