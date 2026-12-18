import type { Metadata } from "next";
import { lookupShortlist } from "../../_meta/lookups";
import { NO_INDEX, OPEN_GRAPH_BASE } from "../../_meta/site";

type Props = { params: Promise<{ token: string }> };

// Reused for up to a minute, so an expired or switched-off link shows within a minute.
export const revalidate = 60;

/**
 * Tab title and link preview for a client shortlist. Never search-indexed, and
 * never shows talent names or the client's name. The page shows its own
 * expired / switched-off / not-found states, so this never 404s.
 */
export default function ShortlistLayout({ children }: { children: React.ReactNode }) {
  return children;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const result = await lookupShortlist(token);
  const base = { robots: NO_INDEX } satisfies Metadata;
  const contact = "Contact Nice People for an updated link.";

  switch (result.kind) {
    case "active":
      return {
        ...base,
        title: result.jobTitle ? `${result.jobTitle} · Shortlist` : "Shortlist",
        description: "Talent we've shortlisted for this casting.",
        openGraph: {
          ...OPEN_GRAPH_BASE,
          title: result.jobTitle ? `${result.jobTitle} · Casting shortlist` : "Casting shortlist",
          description: "Talent we've shortlisted for this casting.",
        },
      };
    case "expired":
      return {
        ...base,
        title: "Link expired",
        description: contact,
        openGraph: { ...OPEN_GRAPH_BASE, title: "This shortlist link has expired", description: contact },
      };
    case "off":
      return {
        ...base,
        title: "Link no longer active",
        description: contact,
        openGraph: { ...OPEN_GRAPH_BASE, title: "This shortlist link is no longer active", description: contact },
      };
    case "missing":
      return {
        ...base,
        title: "Link not found",
        description: contact,
        openGraph: { ...OPEN_GRAPH_BASE, title: "Shortlist link not found", description: contact },
      };
    default:
      return {
        ...base,
        title: "Shortlist",
        openGraph: { ...OPEN_GRAPH_BASE, title: "Casting shortlist", description: "Talent & casting agency" },
      };
  }
}
