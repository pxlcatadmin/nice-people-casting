import { NextResponse } from "next/server";
import { cookies } from "next/headers";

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

  return NextResponse.json({
    ok: true,
    message: "Publishing. The site updates in about a minute.",
  });
}
