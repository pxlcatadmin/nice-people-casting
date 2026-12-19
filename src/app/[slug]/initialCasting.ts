import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase-server";

/**
 * The casting itself, read on the server along with the page, so the form can
 * open straight away instead of showing a placeholder while it asks again.
 * Server only: supabaseAdmin uses the service role key.
 *
 * The same fields /api/jobs/[slug] gives anyone with the link. Castings only:
 * a registration link has to check whether it's been used, which can't wait
 * for this page to be refreshed, so those still load in the browser. Anything
 * that goes wrong (slow, missing, an error) is just "no head start": the page
 * then loads the casting itself, as before, and shows its own error states.
 */

// Past this, the page doesn't wait: it loads the casting in the browser instead.
const TIMEOUT_MS = 1500;

export interface InitialCasting {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  type: string;
  visibility: string;
  asset_config: unknown;
  shoot_date: string | null;
  brief_url: string | null;
}

export const loadInitialCasting = cache(async (slug: string): Promise<InitialCasting | null> => {
  try {
    const { data, error } = await supabaseAdmin
      .from("jobs")
      .select("id, title, slug, description, status, type, visibility, asset_config, shoot_date, brief_url")
      .eq("slug", slug)
      .eq("type", "casting")
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
      .maybeSingle();
    if (error || !data) return null;
    return data as InitialCasting;
  } catch {
    return null;
  }
});
