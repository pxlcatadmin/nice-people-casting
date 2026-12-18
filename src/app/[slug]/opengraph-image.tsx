import { ogCard, OG_SIZE } from "../_meta/og-card";
import { clip, formatShootDate, lookupJob } from "../_meta/lookups";

// Neutral on purpose: the same alt goes with every card here, registrations
// and unknown links included. The casting's own title is in og:title.
export const alt = "Nice People";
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

  // Unknown link, or the casting couldn't be checked: the plain brand card.
  // Never print text taken from the link itself, because a registration link
  // is the person's name.
  if (result.kind !== "found") {
    return ogCard({ subtitle: "Talent & casting agency" });
  }

  const { job } = result;

  // Registration links are personal: never put the person's name in the card.
  if (job.type === "registration") {
    return ogCard({
      title: "Talent registration",
      pill: { label: "Complete your registration", tone: "dark" },
    });
  }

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
