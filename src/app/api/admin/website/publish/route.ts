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

  // Publishing is a rebuild of nicepeople.au from what is in Supabase Storage.
  // That runs in GitHub Actions, which checks every few minutes whether the
  // board has changed since the last publish and rebuilds when it has.
  //
  // Nothing needs to be recorded here: the manifest version already moved when
  // the edit was saved, which is exactly the signal the build watches for. So
  // this endpoint only has to tell the person what is about to happen.
  return NextResponse.json({
    ok: true,
    message: "Publishing. The site updates in a few minutes.",
  });
}
