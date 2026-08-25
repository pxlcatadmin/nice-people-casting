import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/**
 * Publish: rebuild nicepeople.au from what is currently in Supabase Storage.
 *
 * Pings a Netlify build hook, which is just a secret URL. Netlify then pulls
 * the nice-people-talent repo, runs the sync script (download photos, generate
 * image variants, regenerate the pages) and deploys.
 *
 * No GitHub token and no Netlify API token live here: the hook URL is the only
 * secret, it is write-only, and it can be rotated in Netlify at any time.
 */

function isAuthed(cookieStore: ReturnType<typeof cookies> extends Promise<infer T> ? T : never) {
  return cookieStore.get("admin_auth")?.value === process.env.ADMIN_PASSWORD;
}

export async function POST() {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hook = process.env.NETLIFY_BUILD_HOOK;
  if (!hook) {
    return NextResponse.json(
      { error: "Publishing is not switched on yet. Everything you changed is saved." },
      { status: 503 }
    );
  }

  const res = await fetch(hook, { method: "POST", body: "{}" });
  if (!res.ok) {
    return NextResponse.json(
      { error: `Netlify refused the build (${res.status}). Try again in a minute.` },
      { status: 502 }
    );
  }

  // Record what was published, so "unpublished changes" is a fact about the
  // site rather than something a page reload forgets.
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const r = await fetch(`${url}/storage/v1/object/website/manifest.json?t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${key}`, apikey: key },
      cache: "no-store",
    });
    if (r.ok) {
      const m = await r.json();
      m.published_version = m.version;
      await supabase.storage
        .from("website")
        .upload("manifest.json", new Blob([JSON.stringify(m, null, 1)], { type: "application/json" }), {
          upsert: true,
          contentType: "application/json",
          cacheControl: "no-store",
        });
    }
  } catch {
    // the build was already triggered; failing to stamp it is not worth an error
  }

  return NextResponse.json({
    ok: true,
    message: "Publishing. The site updates in about a minute.",
  });
}
