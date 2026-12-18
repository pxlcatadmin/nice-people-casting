import { ogCard, OG_SIZE } from "../_meta/og-card";

// Also used by /castings/private.
export const alt = "Active castings at Nice People";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OGImage() {
  return ogCard({
    title: "Active castings",
    subtitle: "Talent & casting agency",
    pill: { label: "Apply now", tone: "dark" },
  });
}
