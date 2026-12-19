import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase-server";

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
 * Opening a casting from inside the site (a casting in the list, the Castings
 * tab): Next fetches the page from the page you're on, and shows it only once
 * everything the server sends has arrived. A 404 means nothing to that request,
 * and the page shows the same not-found itself when the casting isn't in the
 * list, so it doesn't wait on the database for it. Browsers mark their own page
 * loads "document" and a page's fetches "empty"; without the header (older
 * browsers) the check runs as before.
 */
async function openedInsideTheSite() {
  return (await headers()).get("sec-fetch-dest") === "empty";
}

/** Shows nothing. If the casting certainly isn't there, it turns the page into the 404 (../not-found.tsx). */
async function MissingCastingCheck({ params }: { params: Promise<{ jobId: string }> }) {
  if (await openedInsideTheSite()) return null;
  const { jobId } = await params;
  if (await castingIsMissing(jobId)) notFound();
  return null;
}

/**
 * The check sits next to the page instead of wrapping it, and the page stays a
 * client page like the other admin pages. Waiting on the database first made the
 * page's server render often fail when the site was busy, and a server page
 * wrapping it sometimes didn't match in the browser (a console error).
 * The (review) folder doesn't change the address; it's there so the 404 from
 * this layout still uses the casting's own not-found page, inside the admin header.
 */
export default function ReviewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ jobId: string }> }) {
  return (
    <>
      {children}
      <MissingCastingCheck params={params} />
    </>
  );
}
