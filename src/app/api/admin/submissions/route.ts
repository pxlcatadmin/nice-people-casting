import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { cookies } from "next/headers";

function isAuthed(cookieStore: ReturnType<typeof cookies> extends Promise<infer T> ? T : never) {
  const expected = process.env.ADMIN_PASSWORD;
  // Fail closed. Without this, a deploy missing ADMIN_PASSWORD compares
  // undefined to undefined and authorises every request, cookie or not.
  if (!expected) return false;
  return cookieStore.get("admin_auth")?.value === expected;
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const jobId = request.nextUrl.searchParams.get("job_id");
  const status = request.nextUrl.searchParams.get("status");

  let query = supabase
    .from("submissions")
    .select("*")
    .order("created_at", { ascending: false });

  if (jobId) query = query.eq("job_id", jobId);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;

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
    .from("submissions")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

const STATUSES = ["new", "shortlisted", "booked", "rejected"];

/**
 * Change one submission ({ id, ...fields }) or the status of several at once
 * ({ ids, status }). Only the fields the review page edits can change.
 */
export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if ("status" in body) {
    if (!STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    }
    updates.status = body.status;
  }
  if ("admin_notes" in body) {
    if (body.admin_notes !== null && typeof body.admin_notes !== "string") {
      return NextResponse.json({ error: "admin_notes must be text" }, { status: 400 });
    }
    updates.admin_notes = body.admin_notes;
  }
  if ("display_photos" in body) {
    const v = body.display_photos;
    if (v !== null && !(Array.isArray(v) && v.every((x: unknown) => typeof x === "string"))) {
      return NextResponse.json({ error: "display_photos must be a list of links" }, { status: 400 });
    }
    updates.display_photos = v;
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }

  // Several at once: status only.
  if (Array.isArray(body.ids)) {
    const ids = body.ids.filter((x: unknown): x is string => typeof x === "string");
    if (ids.length === 0 || ids.length > 500 || Object.keys(updates).some((k) => k !== "status")) {
      return NextResponse.json({ error: "ids needs a status and nothing else" }, { status: 400 });
    }
    const { data, error } = await supabase.from("submissions").update(updates).in("id", ids).select("id, status");
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json(data);
  }

  if (typeof body.id !== "string" || !body.id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("submissions")
    .update(updates)
    .eq("id", body.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}
