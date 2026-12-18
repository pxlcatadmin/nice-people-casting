import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase-server";

/**
 * Server-side lookups for tab titles, link previews and the 404 on unknown
 * castings. Server only: supabaseAdmin uses the service role key.
 *
 * Each lookup says whether the row was found, definitely isn't there, or
 * couldn't be checked (network, 500, timeout). Only "missing" may turn into a
 * 404; on "error" the page renders as normal and shows its own error state.
 */

// The page waits for this before it is sent, so don't let a slow database hold it up.
const TIMEOUT_MS = 3000;

export interface JobMeta {
  title: string;
  description: string;
  status: "open" | "closed";
  type: "casting" | "registration";
  visibility: "public" | "private";
  shoot_date: string | null;
}

export type JobLookup =
  | { kind: "found"; job: JobMeta }
  | { kind: "missing" }
  | { kind: "error" };

/** One query per request: the layout, its metadata and the page share it. */
export const lookupJob = cache(async (slug: string): Promise<JobLookup> => {
  try {
    const { data, error } = await supabaseAdmin
      .from("jobs")
      .select("title, description, status, type, visibility, shoot_date")
      .eq("slug", slug)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      .maybeSingle();
    if (error) return { kind: "error" };
    if (!data) return { kind: "missing" };
    return {
      kind: "found",
      job: {
        title: data.title ?? "",
        description: data.description ?? "",
        status: data.status === "closed" ? "closed" : "open",
        type: data.type === "registration" ? "registration" : "casting",
        visibility: data.visibility === "private" ? "private" : "public",
        shoot_date: data.shoot_date ?? null,
      },
    };
  } catch {
    return { kind: "error" };
  }
});

export type ShortlistLookup =
  | { kind: "active"; jobTitle: string }
  | { kind: "expired" }
  | { kind: "off" }
  | { kind: "missing" }
  | { kind: "error" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same rules as /api/shortlist/[token]: switched off first, then expired. */
export const lookupShortlist = cache(async (token: string): Promise<ShortlistLookup> => {
  // Tokens are UUIDs; anything else can't match a link.
  if (!UUID.test(token)) return { kind: "missing" };
  try {
    // The casting's title comes along in the same request (share_links.job_id -> jobs.id).
    const { data: link, error } = await supabaseAdmin
      .from("share_links")
      .select("is_active, expires_at, jobs(title)")
      .eq("token", token)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      .maybeSingle();
    if (error) return { kind: "error" };
    if (!link) return { kind: "missing" };
    if (!link.is_active) return { kind: "off" };
    if (link.expires_at && new Date(link.expires_at) < new Date()) return { kind: "expired" };
    const job = Array.isArray(link.jobs) ? link.jobs[0] : link.jobs;
    if (!job) return { kind: "missing" };
    return { kind: "active", jobTitle: job.title ?? "" };
  } catch {
    return { kind: "error" };
  }
});

/** "20 Jan 2027", the way the castings board writes shoot dates. */
export function formatShootDate(date: string | null): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  return new Date(date.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Cuts text at a word boundary and adds an ellipsis when it's too long. */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const atSpace = cut.lastIndexOf(" ");
  return (atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[\s,.;:·-]+$/, "") + "…";
}
