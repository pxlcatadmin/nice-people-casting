import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/** People a client can pick from: the same statuses the shortlist page shows. */
const VISIBLE_STATUSES = ["shortlisted", "booked"];
const MAX_NOTE_LENGTH = 2000;

/**
 * Saves a client's pick and/or note for one person on a shared shortlist.
 *
 * Body: { submission_id, selected?, note? }. Only the fields that are sent are
 * written, so un-hearting someone keeps the note the client wrote about them,
 * and saving a note never changes whether they're picked.
 *
 * Errors use short codes the page can act on: not_found, revoked, expired,
 * selections_off, not_on_shortlist, bad_request.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  // Validate the share link
  const { data: link } = await supabase
    .from("share_links")
    .select("id, job_id, is_active, allow_selections, expires_at")
    .eq("token", token)
    .single();

  if (!link) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  if (!link.is_active) {
    return NextResponse.json({ error: "revoked" }, { status: 403 });
  }

  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    return NextResponse.json({ error: "expired" }, { status: 403 });
  }

  if (!link.allow_selections) {
    return NextResponse.json({ error: "selections_off" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const { submission_id, selected, note } = (body ?? {}) as {
    submission_id?: unknown;
    selected?: unknown;
    note?: unknown;
  };

  if (typeof submission_id !== "string" || !submission_id) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (selected !== undefined && typeof selected !== "boolean") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (note !== undefined && typeof note !== "string") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (selected === undefined && note === undefined) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // The person must be on this link's shortlist. Stops a client writing picks
  // against submissions from other castings.
  const { data: submission } = await supabase
    .from("submissions")
    .select("id, status")
    .eq("id", submission_id)
    .eq("job_id", link.job_id)
    .maybeSingle();

  if (!submission || !VISIBLE_STATUSES.includes(submission.status)) {
    return NextResponse.json({ error: "not_on_shortlist" }, { status: 404 });
  }

  // Upsert only what was sent. A new row gets the table defaults
  // (selected true, empty note).
  const row: Record<string, unknown> = { share_link_id: link.id, submission_id };
  if (selected !== undefined) row.selected = selected;
  if (note !== undefined) row.note = note.slice(0, MAX_NOTE_LENGTH);

  const { data, error } = await supabase
    .from("client_selections")
    .upsert(row, { onConflict: "share_link_id,submission_id" })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}
