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
  /** Only with GET ?stats=1, and missing if the counts couldn't be read. */
  stats?: { new: number; shortlisted: number; booked: number; rejected: number };
  latest_submission_at?: string | null;
  active_links?: number;
}

export type ShowKey = "all" | "open" | "closed" | "registrations";

export type SortKey = "newest" | "oldest" | "title" | "submissions";

export const PUBLIC_ORIGIN = "https://casting.nicepeople.au";

export function submissionCount(job: ListJob): number {
  return job.submissions?.[0]?.count || 0;
}

export function formatDate(date: string): string {
  return new Date(date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

/** True if a YYYY-MM-DD date is before today (in the admin's own time zone). */
export function isPastDate(date: string): boolean {
  const d = new Date(date + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d < today;
}

export function publicLink(job: Pick<ListJob, "slug">): string {
  return `${PUBLIC_ORIGIN}/${job.slug}`;
}

/** Plural helper: plural(3, "submission") -> "3 submissions". */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}
