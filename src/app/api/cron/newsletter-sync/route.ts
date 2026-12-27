import { NextResponse } from "next/server";
import { Resend } from "resend";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { syncNewsletter } from "@/lib/mailing-list";

const resend = new Resend(process.env.RESEND_API_KEY);

const EMAIL_FROM = process.env.EMAIL_FROM || "Nice People <hello@nicepeople.au>";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "info@nicepeople.au";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_GAP_MS = 10 * 60 * 1000;

/**
 * Runs once a day (vercel.json). Anyone can open this address, so it takes no
 * input, says nothing about the list, and does nothing if it ran in the last
 * ten minutes.
 */
export async function GET() {
  const started = Date.now();

  // Claim the run in one step, so two calls at once can't both go ahead.
  const { data: claimed, error: claimError } = await supabase
    .from("newsletter_sync")
    .update({ last_run: new Date(started).toISOString() })
    .eq("id", 1)
    .lt("last_run", new Date(started - MIN_GAP_MS).toISOString())
    .select("id");
  if (claimError) {
    console.error("[newsletter-sync] Could not start:", JSON.stringify(claimError));
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  if (!claimed.length) return NextResponse.json({ ok: true, skipped: true });

  try {
    const result = await syncNewsletter(started + 40_000);
    console.log("[newsletter-sync]", JSON.stringify(result));

    // e.g. the Resend plan is full. Nobody would notice otherwise.
    if (result.failed) {
      const { error } = await resend.emails.send({
        from: EMAIL_FROM,
        to: ADMIN_EMAIL,
        subject: `${result.failed} people could not be added to the newsletter list`,
        text: `They are safe in the master database in Supabase, but Resend would not take them.\n\nResend said: ${result.problem}\n\nThis is tried again every day. If Resend says a limit has been reached, the plan needs more contacts.`,
      });
      if (error) console.error("[newsletter-sync] Team email failed:", JSON.stringify(error));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[newsletter-sync] Failed:", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
