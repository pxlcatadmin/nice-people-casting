import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clip, formatShootDate, lookupJob, type JobLookup } from "../_meta/lookups";
import { NO_INDEX, OPEN_GRAPH_BASE } from "../_meta/site";
import { loadInitialCasting } from "./initialCasting";
import { InitialCastingProvider } from "./InitialCastingProvider";

type Props = { params: Promise<{ slug: string }> };

// Each casting link is rendered on its first visit and then reused for up to a
// minute (like /castings), so the lookup below doesn't add a database round trip
// to every visit, and a closed or renamed casting shows within a minute.
export const revalidate = 60;

/**
 * Tab title and link preview for a casting or registration link, and a real
 * 404 for links that don't exist. The page itself is a client component; a
 * casting comes with it, so the form opens without a loading placeholder.
 */
export default async function CastingLayout({
  children,
  params,
}: Props & { children: React.ReactNode }) {
  const { slug } = await params;
  // Both at once, so the head start doesn't hold the page up.
  const [lookup, casting] = await Promise.all([lookupJob(slug), loadInitialCasting(slug)]);
  // Only a definite "no such casting" is a 404. If the lookup failed, the page
  // loads as normal and shows its own error state.
  if (lookup.kind === "missing") notFound();
  return <InitialCastingProvider casting={casting}>{children}</InitialCastingProvider>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return castingMetadata(slug, await lookupJob(slug));
}

function castingMetadata(slug: string, result: JobLookup): Metadata {
  // "missing" renders the 404 page (with its own noindex). Browsers also get
  // this title streamed in next to the 404 page's own, so it has to read the
  // same: spell it out in full, and pass the template on so not-found.tsx's
  // "Page not found" keeps its " · Nice People" too.
  if (result.kind === "missing") {
    return { title: { absolute: "Page not found · Nice People", template: "%s · Nice People" } };
  }

  // Couldn't check the casting: keep the default title and preview (never
  // anything taken from the link, which for a registration is the person's
  // name), and keep it out of search in case it's private.
  if (result.kind === "error") return { robots: NO_INDEX };

  const { job } = result;
  const url = `/${slug}`;

  // Registration links are personal: keep the person's name out of the title
  // and preview (the slug and the job title both carry it), and out of search.
  if (job.type === "registration") {
    const description = "Complete your talent registration with Nice People.";
    return {
      title: "Registration",
      description,
      robots: NO_INDEX,
      openGraph: { ...OPEN_GRAPH_BASE, title: "Talent registration", description },
    };
  }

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
