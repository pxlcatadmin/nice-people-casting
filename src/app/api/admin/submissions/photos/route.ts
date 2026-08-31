import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { v4 as uuidv4 } from "uuid";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/**
 * Admin photo management for a submission.
 *
 * POST  — upload one or more photos and append them to the curated list.
 *         Files go to the same `submissions` bucket the apply form uses.
 *         Appended to BOTH display_photos and portfolio, so an admin-added
 *         photo becomes part of the record rather than living only in the
 *         curation.
 *
 * Reordering and hiding are plain writes to `display_photos` and go through
 * the existing PATCH on /api/admin/submissions.
 */

function isAuthed(cookieStore: Awaited<ReturnType<typeof cookies>>) {
  const expected = process.env.ADMIN_PASSWORD;
  // Reject when the password is unset, otherwise undefined === undefined
  // would let anyone through.
  if (!expected) return false;
  return cookieStore.get("admin_auth")?.value === expected;
}

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per photo
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic"];

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData();
  const submissionId = formData.get("submission_id") as string | null;
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File);

  if (!submissionId) {
    return NextResponse.json({ error: "submission_id is required" }, { status: 400 });
  }
  if (files.length === 0) {
    return NextResponse.json({ error: "No files supplied" }, { status: 400 });
  }

  // Read current state so we append rather than clobber.
  const { data: submission, error: readError } = await supabase
    .from("submissions")
    .select("id, digis, portfolio, display_photos")
    .eq("id", submissionId)
    .single();

  if (readError || !submission) {
    return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  }

  const digis: string[] = submission.digis || [];
  const portfolio: string[] = submission.portfolio || [];
  // A null display_photos means "not curated yet" — seed it from the current
  // effective order so appending does not silently drop the existing photos.
  const current: string[] = submission.display_photos ?? [...digis, ...portfolio];

  const uploaded: string[] = [];
  const failed: { name: string; reason: string }[] = [];

  for (const file of files) {
    if (file.size === 0) continue;
    if (file.size > MAX_BYTES) {
      failed.push({ name: file.name, reason: `Over 10 MB (${(file.size / 1024 / 1024).toFixed(1)} MB)` });
      continue;
    }
    if (file.type && !ALLOWED.includes(file.type)) {
      failed.push({ name: file.name, reason: `Unsupported type ${file.type}` });
      continue;
    }

    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const dest = `admin-added/${submissionId}/${uuidv4()}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from("submissions")
      .upload(dest, file, { contentType: file.type || "image/jpeg", upsert: false });

    if (uploadError) {
      failed.push({ name: file.name, reason: uploadError.message });
      continue;
    }

    const { data } = supabase.storage.from("submissions").getPublicUrl(dest);
    uploaded.push(data.publicUrl);
  }

  if (uploaded.length === 0) {
    return NextResponse.json(
      { error: "No photos uploaded", failed },
      { status: 400 }
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from("submissions")
    .update({
      display_photos: [...current, ...uploaded],
      portfolio: [...portfolio, ...uploaded],
    })
    .eq("id", submissionId)
    .select("id, digis, portfolio, display_photos")
    .single();

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ ...updated, uploaded: uploaded.length, failed });
}
