import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clip, formatShootDate, lookupJob, type JobLookup } from "../_meta/lookups";
import { NO_INDEX, OPEN_GRAPH_BASE } from "../_meta/site";

type Props = { params: Promise<{ slug: string }> };

// Each casting link is rendered on its first visit and then reused for up to a
// minute (like /castings), so the lookup below doesn't add a database round trip
// to every visit, and a closed or renamed casting shows within a minute.
export const revalidate = 60;

/**
 * Tab title and link preview for a casting or registration link, and a real
 * 404 for links that don't exist. The page itself is a client component.
 */
export default async function CastingLayout({
  children,
  params,
}: Props & { children: React.ReactNode }) {
  const { slug } = await params;
  // Only a definite "no such casting" is a 404. If the lookup failed, the page
  // loads as normal and shows its own error state.
  if ((await lookupJob(slug)).kind === "missing") notFound();
  return children;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return castingMetadata(slug, await lookupJob(slug));
}

function castingMetadata(slug: string, result: JobLookup): Metadata {
  const url = `/${slug}`;

  // Registration links are personal: keep the person's name out of the title
  // and preview (the slug and the job title both carry it), and out of search.
  if (
    (result.kind === "found" && result.job.type === "registration") ||
    (result.kind !== "found" && slug.startsWith("registration-"))
  ) {
    const description = "Complete your talent registration with Nice People.";
    return {
      title: "Registration",
      description,
      robots: NO_INDEX,
      openGraph: { ...OPEN_GRAPH_BASE, title: "Talent registration", description },
    };
  }

  // "missing" renders the 404 page. Browsers get this title streamed in, so it
  // has to match the 404 page's own. On "error" keep the defaults.
  if (result.kind === "missing") return { title: "Page not found" };
  if (result.kind === "error") return {};

  const { job } = result;

  if (job.status === "closed") {
    const description = "This casting is no longer accepting submissions.";
    return {
      title: `${job.title} (closed)`,
      description,
      robots: NO_INDEX,
      openGraph: {
        ...OPEN_GRAPH_BASE,
        title: `${job.title} · Applications closed`,
        description,
        url,
      },
    };
  }

  const shoot = formatShootDate(job.shoot_date);
  const description =
    [shoot && `Shoot ${shoot}.`, clip(job.description, shoot ? 140 : 155)]
      .filter(Boolean)
      .join(" ") || "Apply online with Nice People.";
  const isPrivate = job.visibility === "private";

  return {
    title: job.title,
    description,
    // Private castings are only for people who have the link.
    ...(isPrivate ? { robots: NO_INDEX } : { alternates: { canonical: url } }),
    openGraph: { ...OPEN_GRAPH_BASE, title: job.title, description, url },
  };
}
