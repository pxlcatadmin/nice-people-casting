import { ogCard, OG_SIZE } from "../../_meta/og-card";

export const alt = "Private castings at Nice People";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OGImage() {
  return ogCard({
    title: "Private castings",
    subtitle: "Talent & casting agency",
    pill: { label: "Apply now", tone: "dark" },
  });
}
