import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { cookies } from "next/headers";
import { CLIENT_LINK_STATUSES } from "@/lib/shortlist-visibility";

function isAuthed(cookieStore: ReturnType<typeof cookies> extends Promise<infer T> ? T : never) {
  const expected = process.env.ADMIN_PASSWORD;
  // Fail closed. Without this, a deploy missing ADMIN_PASSWORD compares
  // undefined to undefined and authorises every request, cookie or not.
  if (!expected) return false;
  return cookieStore.get("admin_auth")?.value === expected;
}

/** null to clear, an ISO date string to set; undefined means "not valid". */
function parseExpiry(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const jobId = request.nextUrl.searchParams.get("job_id");
  if (!jobId) {
    return NextResponse.json({ error: "job_id required" }, { status: 400 });
  }

  const { data: links, error } = await supabase
    .from("share_links")
    .select("*")
    .eq("job_id", jobId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // The client page shows people who are shortlisted or booked right now, so a
  // pick only counts while that person is still on the link. Older picks (they
  // went back to New or were rejected) are returned too, with on_shortlist:
  // false, so admin can say how many dropped off.
  const linkIds = (links || []).map((l) => l.id);
  const [{ data: picks, error: picksError }, { data: onLink, error: onLinkError }] = await Promise.all([
    linkIds.length
      ? supabase
          .from("client_selections")
          .select("share_link_id, submission_id, note, created_at")
          .in("share_link_id", linkIds)
          .eq("selected", true)
      : Promise.resolve({ data: [] as { share_link_id: string; submission_id: string; note: string | null; created_at: string }[], error: null }),
    supabase.from("submissions").select("id").eq("job_id", jobId).in("status", [...CLIENT_LINK_STATUSES]),
  ]);

  if (picksError || onLinkError) {
    return NextResponse.json({ error: (picksError || onLinkError)!.message }, { status: 500 });
  }

  const onShortlist = new Set((onLink || []).map((s) => s.id));
  const linksWithCounts = (links || []).map((link) => {
    const selections = (picks || [])
      .filter((p) => p.share_link_id === link.id)
      .map((p) => ({
        submission_id: p.submission_id,
        note: p.note || "",
        created_at: p.created_at,
        on_shortlist: onShortlist.has(p.submission_id),
      }));
    const current = selections.filter((p) => p.on_shortlist).length;
    return {
      ...link,
      selections,
      selection_count: current,
      stale_selection_count: selections.length - current,
    };
  });

  return NextResponse.json(linksWithCounts);
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body.job_id !== "string" || !body.job_id) {
    return NextResponse.json({ error: "job_id required" }, { status: 400 });
  }
  const expires = parseExpiry(body.expires_at);
  if (expires === undefined) {
    return NextResponse.json({ error: "expires_at must be a date or null" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("share_links")
    .insert({
      job_id: body.job_id,
      client_name: typeof body.client_name === "string" ? body.client_name.trim().slice(0, 120) : "",
      allow_selections: body.allow_selections !== false,
      expires_at: expires,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !body.id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  // Only these can change. Never the token, the casting or the created date.
  const updates: Record<string, unknown> = {};
  if (typeof body.is_active === "boolean") updates.is_active = body.is_active;
  if (typeof body.allow_selections === "boolean") updates.allow_selections = body.allow_selections;
  if (typeof body.client_name === "string") updates.client_name = body.client_name.trim().slice(0, 120);
  if ("expires_at" in body) {
    const expires = parseExpiry(body.expires_at);
    if (expires === undefined) {
      return NextResponse.json({ error: "expires_at must be a date or null" }, { status: 400 });
    }
    updates.expires_at = expires;
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }
  const id = body.id;

  const { data, error } = await supabase
    .from("share_links")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

export async function DELETE(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("share_links")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
