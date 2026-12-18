import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

function parseRoleFromNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const match = notes.match(/Role:\s*([^\n]+)/i);
  if (!match) return null;
  const raw = match[1].trim();
  const lower = raw.toLowerCase();
  if (lower.includes("brother")) return "Brother";
  if (lower.includes("mum") || lower.includes("mother")) return "Mum";
  if (lower.includes("hero") || lower.includes("supporting")) return "Hero";
  return raw;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// "No rows" from .single(); anything else is a real failure, not a missing link.
const NO_ROWS = "PGRST116";

/**
 * The client's view of a shared shortlist.
 *
 * 404 not_found / 403 revoked / 403 expired mean the link itself is gone.
 * Any other failure is a 500 server_error, so the page can offer "Try again"
 * instead of telling the client their link is dead.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  // Tokens are UUIDs. Anything else can't be a link (and Postgres would
  // reject it as a type error rather than "no rows").
  if (!UUID.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Find the share link
  const { data: link, error: linkError } = await supabase
    .from("share_links")
    .select("*")
    .eq("token", token)
    .single();

  if (linkError && linkError.code !== NO_ROWS) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (!link) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  if (!link.is_active) {
    return NextResponse.json({ error: "revoked" }, { status: 403 });
  }

  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    return NextResponse.json({ error: "expired" }, { status: 403 });
  }

  // Get job info
  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, title, description")
    .eq("id", link.job_id)
    .single();

  if (jobError && jobError.code !== NO_ROWS) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (!job) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Shortlisted and booked people. Booked people stay on the link (with a
  // "Booked" tag) so someone the client picked doesn't vanish once the
  // agency books them.
  const { data: submissions, error: subsError } = await supabase
    .from("submissions")
    .select("*")
    .eq("job_id", link.job_id)
    .in("status", ["shortlisted", "booked"])
    .order("created_at", { ascending: true });

  // Get existing client selections for this link
  const { data: selections, error: selError } = await supabase
    .from("client_selections")
    .select("*")
    .eq("share_link_id", link.id);

  if (subsError || selError) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const selectionMap = new Map(
    (selections || []).map((s) => [s.submission_id, s])
  );

  // Strip private fields, merge selection state, expose parsed role
  const publicSubmissions = (submissions || []).map((s) => ({
    id: s.id,
    first_name: s.first_name,
    last_name: s.last_name,
    instagram: s.instagram,
    gender: s.gender,
    height_cm: s.height_cm,
    hair_color: s.hair_color,
    eye_color: s.eye_color,
    experience_level: s.experience_level,
    experience_notes: s.experience_notes,
    // Curated order when an admin has set one, otherwise the original
    // digis-then-portfolio order. Hidden photos are simply absent from
    // display_photos; the originals are untouched on the submission.
    photos: s.display_photos ?? [...(s.digis || []), ...(s.portfolio || [])],
    self_tape_url: s.self_tape_url || "",
    role: parseRoleFromNotes(s.admin_notes),
    booked: s.status === "booked",
    selected: selectionMap.get(s.id)?.selected || false,
    selection_note: selectionMap.get(s.id)?.note || "",
  }));

  return NextResponse.json({
    job: { title: job.title, description: job.description },
    submissions: publicSubmissions,
    allow_selections: link.allow_selections,
    client_name: link.client_name,
  });
}
