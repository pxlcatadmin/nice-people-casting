import type { Metadata } from "next";
import { OPEN_GRAPH_BASE } from "../_meta/site";

const description = "Castings open now at Nice People. Apply online.";

// /castings/private has its own title (private/layout.tsx) and noindex (its page).
export const metadata: Metadata = {
  // A plain string here would drop the " · Nice People" suffix from
  // /castings/private, so pass the template on.
  title: { default: "Castings", template: "%s · Nice People" },
  description,
  alternates: { canonical: "/castings" },
  openGraph: {
    ...OPEN_GRAPH_BASE,
    title: "Active castings",
    description,
    url: "/castings",
  },
};

export default function CastingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
