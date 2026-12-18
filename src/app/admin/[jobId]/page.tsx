import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase-server";
import JobReviewPage from "./JobReview";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True only when you're signed in and this casting certainly isn't there, so
 * the page can answer with a real 404. Signed out, the page itself sends you
 * to sign in first; if the check can't be made, the page loads as usual and
 * shows its own error or not-found state.
 */
async function castingIsMissing(jobId: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || (await cookies()).get("admin_auth")?.value !== expected) return false;
  // Casting ids are UUIDs, so anything else can't be one.
  if (!UUID.test(jobId)) return true;
  const { data, error } = await supabaseAdmin.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (error) return false;
  return !data;
}

/**
 * Shows nothing. If the casting certainly isn't there, it turns the page into
 * the 404 (not-found.tsx). It sits next to the page instead of wrapping it, so
 * the page renders straight away: making the page wait on the database first
 * meant its server render often failed when other requests came in at the
 * same time ("useToast must be used inside <UIProvider>"), and it fell back to
 * rendering in the browser.
 */
async function MissingCastingCheck({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (await castingIsMissing(jobId)) notFound();
  return null;
}

export default function Page({ params }: { params: Promise<{ jobId: string }> }) {
  return (
    <>
      <JobReviewPage />
      <MissingCastingCheck params={params} />
    </>
  );
}
