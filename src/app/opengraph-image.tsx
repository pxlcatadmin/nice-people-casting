import { ogCard, OG_SIZE } from "./_meta/og-card";

export const alt = "Nice People, talent and casting agency";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OGImage() {
  return ogCard({
    subtitle: "Talent & casting agency",
    pill: { label: "View active castings", tone: "dark" },
  });
}
