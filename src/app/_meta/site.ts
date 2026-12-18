import type { Metadata } from "next";

/**
 * A page that sets its own openGraph replaces the root layout's whole openGraph
 * object, so spread this in to keep the site name, type and locale.
 * Keep it in step with the openGraph block in src/app/layout.tsx.
 */
export const OPEN_GRAPH_BASE = {
  siteName: "Nice People Casting",
  type: "website",
  locale: "en_AU",
} satisfies Metadata["openGraph"];

/** Keep out of search results (and don't follow links from the page). */
export const NO_INDEX = { index: false, follow: false } satisfies Metadata["robots"];
