import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;

  const { data: job, error } = await supabase
    .from("jobs")
    .select("id, title, slug, description, status, type, visibility, asset_config, shoot_date, brief_url")
    .eq("slug", slug)
    .maybeSingle();

  // A database or network failure is not the same as a missing casting: the
  // form shows "Try again" for a 500 and "Page not found" only for a 404.
  if (error) {
    console.error("[jobs] lookup failed:", error);
    return NextResponse.json({ error: "Couldn't load this casting." }, { status: 500 });
  }

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  // A registration link is made for one person. If it has already been used,
  // say when, so someone checking their link sees they're registered instead of
  // a blank form. Read only; a failed lookup just leaves it out.
  if (job.type === "registration") {
    const { data: latest, error: latestError } = await supabase
      .from("submissions")
      .select("created_at")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1);
    if (latestError) {
      console.error("[jobs] registration lookup failed:", latestError);
    } else if (latest && latest.length > 0) {
      return NextResponse.json({ ...job, registered_at: latest[0].created_at });
    }
  }

  return NextResponse.json(job);
}
