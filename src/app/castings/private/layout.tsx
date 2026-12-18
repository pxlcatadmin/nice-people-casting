import type { Metadata } from "next";
import { OPEN_GRAPH_BASE } from "../../_meta/site";

// The page itself sets robots noindex.
export const metadata: Metadata = {
  title: "Private castings",
  alternates: { canonical: null },
  openGraph: {
    ...OPEN_GRAPH_BASE,
    title: "Private castings",
    description: "Castings open now at Nice People. Apply online.",
    url: "/castings/private",
  },
};

export default function PrivateCastingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
