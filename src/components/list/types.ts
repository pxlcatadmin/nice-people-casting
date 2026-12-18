import type { AssetConfig } from "./assetConfig";

/** A row from GET /api/admin/jobs, as the castings list uses it. */
export interface ListJob {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  type: string;
  visibility: string;
  asset_config: AssetConfig | null;
  shoot_date: string | null;
  brief_url: string | null;
  created_at: string;
  submissions: { count: number }[];
}

export type SortKey = "newest" | "oldest" | "title" | "submissions";

export const PUBLIC_ORIGIN = "https://casting.nicepeople.au";

export function submissionCount(job: ListJob): number {
  return job.submissions?.[0]?.count || 0;
}

export function formatDate(date: string): string {
  return new Date(date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export function publicLink(job: Pick<ListJob, "slug">): string {
  return `${PUBLIC_ORIGIN}/${job.slug}`;
}
