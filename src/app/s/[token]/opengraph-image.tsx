import { ogCard, OG_SIZE } from "../../_meta/og-card";
import { clip, lookupShortlist } from "../../_meta/lookups";

export const alt = "Casting shortlist from Nice People";
export const size = OG_SIZE;
export const contentType = "image/png";
// Redrawn at most once a minute, so an expired or switched-off link updates.
export const revalidate = 60;

// Never shows talent names or the client's name, only the casting.
export default async function OGImage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = await lookupShortlist(token);

  switch (result.kind) {
    case "active":
      return ogCard({
        title: clip(result.jobTitle, 56) || "Casting shortlist",
        subtitle: result.jobTitle ? "Casting shortlist" : undefined,
      });
    case "expired":
      return ogCard({
        subtitle: "Casting shortlist",
        pill: { label: "Link expired", tone: "soft" },
      });
    case "off":
      return ogCard({
        subtitle: "Casting shortlist",
        pill: { label: "Link no longer active", tone: "soft" },
      });
    case "missing":
      return ogCard({
        subtitle: "Casting shortlist",
        pill: { label: "Link not found", tone: "soft" },
      });
    default:
      return ogCard({ subtitle: "Casting shortlist" });
  }
}
