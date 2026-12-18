import { ogCard, OG_SIZE } from "../_meta/og-card";
import { clip, formatShootDate, lookupJob } from "../_meta/lookups";

export const alt = "Casting at Nice People";
export const size = OG_SIZE;
export const contentType = "image/png";
// Redrawn at most once a minute, so a renamed or closed casting updates.
export const revalidate = 60;

export default async function OGImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await lookupJob(slug);

  // Registration links are personal: never put the person's name in the card.
  if (
    (result.kind === "found" && result.job.type === "registration") ||
    (result.kind !== "found" && slug.startsWith("registration-"))
  ) {
    return ogCard({
      title: "Talent registration",
      pill: { label: "Complete your registration", tone: "dark" },
    });
  }

  if (result.kind === "missing") {
    return ogCard({ subtitle: "Talent & casting agency" });
  }

  if (result.kind === "error") {
    // Couldn't check the casting: show its name from the link, with no call to action.
    const fromSlug = slug.replace(/-+/g, " ").trim();
    return ogCard({
      title: clip(fromSlug.charAt(0).toUpperCase() + fromSlug.slice(1), 56),
    });
  }

  const { job } = result;
  if (job.status === "closed") {
    return ogCard({
      title: clip(job.title, 56),
      pill: { label: "Applications closed", tone: "soft" },
    });
  }

  const shoot = formatShootDate(job.shoot_date);
  return ogCard({
    title: clip(job.title, 56),
    subtitle: shoot ? `Shoot ${shoot}` : undefined,
    pill: { label: "Apply now", tone: "dark" },
  });
}
