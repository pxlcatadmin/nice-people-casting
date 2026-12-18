import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/**
 * Publish: rebuild nicepeople.au from the board in Supabase.
 *
 * The build runs in GitHub Actions (.github/workflows/publish.yml in
 * pxlcatadmin/nice-people-talent). It compares website_settings.version to
 * website_settings.published_version and rebuilds when they differ, and it
 * also runs on a five-minute schedule as a safety net.
 *
 * This endpoint used to return "Publishing..." without doing or checking
 * anything at all, trusting the save to have moved the version. That made a
 * broken pipeline look identical to a working one for a whole day, so now:
 *
 *   POST  triggers the build immediately when GITHUB_PUBLISH_TOKEN is set,
 *         and otherwise says plainly that the scheduled run will pick it up.
 *   GET   reports where the site actually is, so the page can show real
 *         progress instead of a hopeful sentence.
 */

const REPO = process.env.PUBLISH_REPO || "pxlcatadmin/nice-people-talent";
const WORKFLOW = "publish.yml";

function isAuthed(cookieStore: Awaited<ReturnType<typeof cookies>>) {
  // An unset password must never authorise anyone: undefined === undefined.
  if (!process.env.ADMIN_PASSWORD) return false;
  return cookieStore.get("admin_auth")?.value === process.env.ADMIN_PASSWORD;
}

/** Current board version and the version the live site was built from. */
async function versions() {
  const { data, error } = await supabase
    .from("website_settings")
    .select("version, published_version")
    .eq("id", 1)
    .single();
  if (error) throw new Error(error.message);
  return {
    version: (data?.version as number) ?? 0,
    published: (data?.published_version as number | null) ?? null,
  };
}

/** Ask GitHub to run the workflow now. Returns null on success, else why not. */
async function trigger(): Promise<string | null> {
  const token = process.env.GITHUB_PUBLISH_TOKEN;
  if (!token) return "no-token";
  let res: Response;
  try {
    res = await fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      }
    );
  } catch (e) {
    return `GitHub could not be reached: ${(e as Error).message}`;
  }
  // 204 No Content is success for this endpoint.
  if (res.status === 204) return null;
  const body = await res.text().catch(() => "");
  return `GitHub refused the build (${res.status}). ${body.slice(0, 200)}`;
}

export async function GET() {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const { version, published } = await versions();
    return NextResponse.json({
      version,
      published,
      upToDate: published !== null && published >= version,
      instant: Boolean(process.env.GITHUB_PUBLISH_TOKEN),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
}

export async function POST() {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let version: number;
  let published: number | null;
  try {
    ({ version, published } = await versions());
  } catch (e) {
    // A sentence for the page, and the raw reason behind "Details".
    return NextResponse.json(
      {
        error: "Couldn't read the board, so nothing was published. Try again in a moment.",
        detail: (e as Error).message,
      },
      { status: 503 }
    );
  }

  const failed = await trigger();

  if (failed === null) {
    return NextResponse.json({
      ok: true,
      version,
      started: true,
      message: "Building the site now. This takes about four minutes.",
    });
  }

  // No token configured: the scheduled run is the only path, and it only
  // builds when there is something to build. Say which of those is true.
  if (failed === "no-token") {
    if (published !== null && published >= version) {
      return NextResponse.json({
        ok: true,
        version,
        started: false,
        upToDate: true,
        message: "Everything on the board is already on the site.",
      });
    }
    // The workflow's schedule says every 5 minutes; GitHub actually honours it
    // every 29 to 53 minutes. Promise what happens, not what the cron says.
    return NextResponse.json({
      ok: true,
      version,
      started: false,
      message: "Queued. GitHub usually starts this within the hour, then it takes a few minutes.",
    });
  }

  // GitHub's own reply is long and technical. Say what happened in a sentence,
  // keep the raw text for "Details". Nothing about the build itself changes.
  const unreachable = failed.startsWith("GitHub could not be reached");
  return NextResponse.json(
    {
      error: unreachable
        ? "Couldn't reach GitHub to start the build. The board is saved, so try again in a moment."
        : "GitHub didn't accept the request to build the site. The board is saved, so try again, or check the publish settings if it keeps happening.",
      detail: failed,
    },
    { status: 502 }
  );
}
