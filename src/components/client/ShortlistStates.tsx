import Image from "next/image";
import type { ReactNode } from "react";
import { StatePage } from "@/components/ui/StatePage";
import { Skeleton } from "@/components/ui/Skeleton";

export const AGENCY_EMAIL = "info@nicepeople.au";
export const AGENCY_INSTAGRAM = "https://instagram.com/nicepeopleau";

export type DeadReason = "expired" | "revoked" | "not_found";

/**
 * The client shortlist's sticky top bar. The logo isn't a link: a client has
 * nowhere else on this site to go.
 */
export function ShortlistHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-nice-border bg-white/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Image
          src="/nice-people-logo.png"
          alt="Nice People"
          width={72}
          height={32}
          unoptimized
          priority
          className="shrink-0"
        />
        {children}
      </div>
    </header>
  );
}

/** Shown while the shortlist loads: the real header, then grey cards shaped like the grid. */
export function ShortlistSkeleton() {
  return (
    <div className="min-h-dvh bg-white" aria-busy="true">
      <ShortlistHeader />
      <main id="main" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <p className="sr-only" role="status">
          Loading the shortlist…
        </p>
        <Skeleton className="h-7 w-64 max-w-full" />
        <Skeleton className="mt-2 h-4 w-20" />
        <Skeleton className="mt-4 h-4 w-full max-w-xl" />
        <Skeleton className="mt-1.5 h-4 w-2/3 max-w-sm" />
        <ul className="mt-8 grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i}>
              <Skeleton className="aspect-[3/4] rounded-xl sm:rounded-2xl" />
              <Skeleton className="mt-2.5 h-4 w-3/5" />
              <Skeleton className="mt-1.5 h-3 w-2/5" />
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

const DEAD_COPY: Record<DeadReason, { title: string; message: string }> = {
  expired: {
    title: "This link has expired",
    message: "Email us and we'll send you a new one.",
  },
  revoked: {
    title: "This link has been switched off",
    message: "Email us if you still need to see this shortlist.",
  },
  not_found: {
    title: "Link not found",
    message: "Check the link is complete, or email us for a new one.",
  },
};

/** Expired, switched off or missing link: say which, and give a way to reach the agency. */
export function DeadLinkPage({ reason, note }: { reason: DeadReason; note?: string }) {
  const copy = DEAD_COPY[reason];
  return (
    <StatePage
      logoHref={null}
      title={copy.title}
      message={note ? `${note} ${copy.message}` : copy.message}
      primary={{ label: "Email Nice People", href: `mailto:${AGENCY_EMAIL}` }}
    >
      or message{" "}
      <a
        href={AGENCY_INSTAGRAM}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-nice-black underline-offset-2 hover:underline"
      >
        @nicepeopleau
      </a>{" "}
      on Instagram
    </StatePage>
  );
}
