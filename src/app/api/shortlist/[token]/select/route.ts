import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/** People a client can pick from: the same statuses the shortlist page shows. */
const VISIBLE_STATUSES = ["shortlisted", "booked"];
const MAX_NOTE_LENGTH = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// "No rows" from .single(); anything else is a real failure, not a missing link.
const NO_ROWS = "PGRST116";
// A row for this person and link already exists (unique share_link_id, submission_id).
const DUPLICATE = "23505";

const serverError = () => NextResponse.json({ error: "server_error" }, { status: 500 });

/**
 * Saves a client's pick and/or note for one person on a shared shortlist.
 *
 * Body: { submission_id, selected?, note? }. Only the fields that are sent are
 * written, so un-hearting someone keeps the note the client wrote about them,
 * and saving a note never changes whether they're picked (a note for someone
 * with no row yet is stored as not picked).
 *
 * Errors use short codes the page can act on: not_found, revoked, expired,
 * selections_off, not_on_shortlist, bad_request. Anything that goes wrong on
 * our side is a 500 server_error, never "not found", so the page offers
 * Try again instead of saying the link is dead.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  // Tokens are UUIDs. Anything else can't be a link (and Postgres would
  // reject it as a type error rather than "no rows").
  if (!UUID.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Validate the share link
  const { data: link, error: linkError } = await supabase
    .from("share_links")
    .select("id, job_id, is_active, allow_selections, expires_at")
    .eq("token", token)
    .single();

  if (linkError && linkError.code !== NO_ROWS) return serverError();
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

  if (typeof submission_id !== "string" || !UUID.test(submission_id)) {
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
  const { data: submission, error: submissionError } = await supabase
    .from("submissions")
    .select("id, status")
    .eq("id", submission_id)
    .eq("job_id", link.job_id)
    .maybeSingle();

  if (submissionError) return serverError();
  if (!submission || !VISIBLE_STATUSES.includes(submission.status)) {
    return NextResponse.json({ error: "not_on_shortlist" }, { status: 404 });
  }

  const key = { share_link_id: link.id, submission_id };
  const trimmedNote = note === undefined ? undefined : note.slice(0, MAX_NOTE_LENGTH);

  if (selected !== undefined) {
    // A pick (with or without a note): upsert only what was sent.
    const row: Record<string, unknown> = { ...key, selected };
    if (trimmedNote !== undefined) row.note = trimmedNote;
    const { data, error } = await supabase
      .from("client_selections")
      .upsert(row, { onConflict: "share_link_id,submission_id" })
      .select()
      .single();
    if (error) return serverError();
    return NextResponse.json(data);
  }

  // A note on its own. The table default for a new row is "picked", so never
  // let a note create one that way: a pick that failed must stay failed.
  const updateNote = () =>
    supabase
      .from("client_selections")
      .update({ note: trimmedNote })
      .eq("share_link_id", link.id)
      .eq("submission_id", submission_id)
      .select();

  const updated = await updateNote();
  if (updated.error) return serverError();
  if (updated.data && updated.data.length > 0) return NextResponse.json(updated.data[0]);

  const inserted = await supabase
    .from("client_selections")
    .insert({ ...key, selected: false, note: trimmedNote })
    .select()
    .single();
  if (!inserted.error) return NextResponse.json(inserted.data);

  // A pick for this person landed in between: write the note onto it.
  if (inserted.error.code === DUPLICATE) {
    const retried = await updateNote();
    if (!retried.error && retried.data && retried.data.length > 0) return NextResponse.json(retried.data[0]);
  }
  return serverError();
}
