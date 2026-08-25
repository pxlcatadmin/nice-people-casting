import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { cookies } from "next/headers";

/**
 * The Website section of the admin.
 *
 * Supabase Storage bucket "website" is the SOURCE OF TRUTH for what appears on
 * nicepeople.au: which models are on the board, in what order, and which photos
 * each has, in what order. The static site is rebuilt from this on Publish.
 *
 * Layout:
 *   website/manifest.json            board order + per-model photo order
 *   website/models/<slug>/<file>     the photos themselves
 *
 * The manifest holds the ORDER; storage holds the FILES. Reordering only
 * rewrites the manifest, so dragging photos around never moves bytes.
 */

const BUCKET = "website";
const MANIFEST = "manifest.json";

export interface WebsiteModel {
  name: string;
  full_name: string;
  photos: string[];
  /** Date (YYYY-MM-DD) we last spoke to them. Stamped by a button, never guessed. */
  last_check_in?: string;
  /** Date (YYYY-MM-DD) of their last test shoot. */
  last_test_shoot?: string;
}
export interface Manifest {
  version: number;
  /** The version that was last pushed to the live site. */
  published_version?: number;
  /** Live on nicepeople.au, in this exact order. */
  board: string[];
  /** Signed, but not on the site yet. Same records, just not published. */
  waiting?: string[];
  models: Record<string, WebsiteModel>;
}

function isAuthed(cookieStore: ReturnType<typeof cookies> extends Promise<infer T> ? T : never) {
  const expected = process.env.ADMIN_PASSWORD;
  // Without this guard, a deploy missing ADMIN_PASSWORD would compare
  // undefined to undefined and let the whole internet in.
  if (!expected) return false;
  return cookieStore.get("admin_auth")?.value === expected;
}

/**
 * Read the manifest, bypassing the storage CDN.
 *
 * supabase.storage.download() is served through a CDN that kept handing back a
 * manifest from before the last save, so edits appeared to vanish on refresh.
 * Fetching the object directly with a cache-busting param and no-store is the
 * only reliable way to always see our own writes.
 */
async function readManifest(): Promise<Manifest> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Storage is not configured.");

  let res: Response;
  try {
    res = await fetch(`${url}/storage/v1/object/${BUCKET}/${MANIFEST}?t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${key}`, apikey: key },
      cache: "no-store",
    });
  } catch (e) {
    throw new Error(`Could not read the board: ${(e as Error).message}. Nothing was saved.`);
  }

  // The ONLY legitimate empty board is a bucket that has no manifest yet.
  // Every other failure must throw, or a one-second outage would be treated as
  // "the board is empty" and the next save would write that over everything.
  if (res.status === 404) return { version: 1, board: [], models: {} };
  if (!res.ok) throw new Error(`Could not read the board (${res.status}). Nothing was saved.`);

  let m: Manifest;
  try {
    m = (await res.json()) as Manifest;
  } catch {
    throw new Error("The board file could not be read. Nothing was saved.");
  }
  if (!Array.isArray(m.board) || typeof m.models !== "object" || m.models === null) {
    throw new Error("The board file looks wrong. Nothing was saved.");
  }
  return m;
}

async function writeManifest(m: Manifest) {
  // Last line of defence: whatever went wrong upstream, refuse to persist a
  // manifest that has lost everyone.
  if (m.board.length === 0 && (m.waiting || []).length === 0 && Object.keys(m.models).length === 0) {
    throw new Error("Refusing to save an empty board.");
  }
  m.version = (m.version || 0) + 1;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(MANIFEST, new Blob([JSON.stringify(m, null, 1)], { type: "application/json" }), {
      upsert: true,
      contentType: "application/json",
      // Storage sits behind a CDN that caches for an hour by default, which
      // served a stale manifest straight after every save. The manifest is tiny
      // and must always be fresh, so it is never cached.
      cacheControl: "no-store",
    });
  if (error) throw new Error(`Could not save the board: ${error.message}`);
  return m;
}

/** Only ever trust a slug we generated: no slashes, no traversal. */
function cleanSlug(s: string | null): string | null {
  if (!s) return null;
  return /^[a-z0-9-]{1,40}$/.test(s) ? s : null;
}
function cleanFile(s: string | null): string | null {
  if (!s) return null;
  return /^[A-Za-z0-9._-]{1,120}$/.test(s) && !s.includes("..") ? s : null;
}

// ---- read the whole board, with viewable urls ----
export async function GET() {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let manifest: Manifest;
  try {
    manifest = await readManifest();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
  const everyone = [...manifest.board, ...(manifest.waiting || [])];
  const paths = everyone.flatMap((slug) =>
    (manifest.models[slug]?.photos || []).map((f) => `models/${slug}/${f}`)
  );

  // the bucket is private, so hand the browser short-lived signed urls
  const urls: Record<string, string> = {};
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
    for (const row of data || []) {
      if (row.path && row.signedUrl) urls[row.path] = row.signedUrl;
    }
  }

  // Anyone who registered through onboarding but has never been added here.
  // This is what stops a new signing quietly falling through the cracks.
  const known = new Set(Object.keys(manifest.models).map((s) => s.toLowerCase()));
  const knownNames = new Set(
    Object.values(manifest.models).map((m) => (m.full_name || "").trim().toLowerCase())
  );
  let newSignings: { name: string; signed_on: string; days: number }[] = [];
  const { data: regs } = await supabase
    .from("jobs")
    .select("title, created_at")
    .eq("type", "registration")
    .order("created_at", { ascending: false })
    .limit(100);
  for (const r of regs || []) {
    const name = (r.title || "").trim();
    const key = name.toLowerCase();
    if (!name || known.has(key) || knownNames.has(key)) continue;
    if (key === "test test") continue;
    const days = Math.floor((Date.now() - new Date(r.created_at).getTime()) / 86400000);
    newSignings.push({ name, signed_on: (r.created_at || "").slice(0, 10), days });
  }
  newSignings = newSignings.filter(
    (v, i, a) => a.findIndex((x) => x.name.toLowerCase() === v.name.toLowerCase()) === i
  );

  return NextResponse.json({ manifest, urls, newSignings });
}

// ---- add photos to a model ----
export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const form = await request.formData();
  const slug = cleanSlug(String(form.get("slug") || ""));
  if (!slug) return NextResponse.json({ error: "Bad slug" }, { status: 400 });

  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return NextResponse.json({ error: "No files" }, { status: 400 });

  let manifest: Manifest;
  try {
    manifest = await readManifest();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
  const model = manifest.models[slug] || { name: slug, full_name: slug, photos: [] };
  const added: string[] = [];

  for (const file of files) {
    // keep names predictable and collision-free; the site renames on build anyway
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    let base = `${slug}-model-melbourne-${String(model.photos.length + added.length + 1).padStart(2, "0")}.${ext}`;
    let n = 1;
    while (model.photos.includes(base) || added.includes(base)) {
      base = `${slug}-model-melbourne-${String(model.photos.length + added.length + 1 + n).padStart(2, "0")}.${ext}`;
      n++;
    }
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(`models/${slug}/${base}`, file, { upsert: true, contentType: file.type || "image/jpeg" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    added.push(base);
  }

  model.photos = [...model.photos, ...added];
  manifest.models[slug] = model;
  // Adding a photo must never put someone on the public site. Going live is
  // always a deliberate press of "put on the site".
  if (!manifest.board.includes(slug) && !(manifest.waiting || []).includes(slug)) {
    manifest.waiting = [...(manifest.waiting || []), slug];
  }
  await writeManifest(manifest);

  return NextResponse.json({ ok: true, added });
}

// ---- remove one photo, or a whole model ----
export async function DELETE(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const slug = cleanSlug(request.nextUrl.searchParams.get("slug"));
  const file = cleanFile(request.nextUrl.searchParams.get("file"));
  if (!slug) return NextResponse.json({ error: "Bad slug" }, { status: 400 });

  let manifest: Manifest;
  try {
    manifest = await readManifest();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
  const model = manifest.models[slug];
  if (!model) return NextResponse.json({ error: "Unknown model" }, { status: 404 });

  if (file) {
    await supabase.storage.from(BUCKET).remove([`models/${slug}/${file}`]);
    model.photos = model.photos.filter((p) => p !== file);
  } else {
    if (model.photos.length) {
      await supabase.storage.from(BUCKET).remove(model.photos.map((p) => `models/${slug}/${p}`));
    }
    delete manifest.models[slug];
    manifest.board = manifest.board.filter((s) => s !== slug);
  }

  try {
    await writeManifest(manifest);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

// ---- reorder the board, reorder a model's photos, or rename ----
export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as {
    board?: string[];
    live?: boolean;
    create?: { slug: string; full_name: string };
    slug?: string;
    photos?: string[];
    full_name?: string;
    last_check_in?: string | null;
    last_test_shoot?: string | null;
  };
  let manifest: Manifest;
  try {
    manifest = await readManifest();
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }

  // add a brand new person, straight from a signing, with no photos yet
  if (body.create) {
    const slug = cleanSlug(body.create.slug.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, ""));
    if (!slug) return NextResponse.json({ error: "Bad name" }, { status: 400 });
    if (!manifest.models[slug]) {
      manifest.models[slug] = { name: slug, full_name: body.create.full_name || slug, photos: [] };
      manifest.waiting = [...(manifest.waiting || []), slug];
    }
  }

  // move between live and not-live. a person with no photos can never go live,
  // because the site would render a profile with nothing on it.
  if (body.slug && typeof body.live === "boolean") {
    const slug = cleanSlug(body.slug);
    const model = slug ? manifest.models[slug] : null;
    if (!slug || !model) return NextResponse.json({ error: "Unknown model" }, { status: 404 });
    if (body.live && model.photos.length === 0) {
      return NextResponse.json(
        { error: `${slug} has no photos yet, so they cannot go on the site.` },
        { status: 400 }
      );
    }
    manifest.board = manifest.board.filter((s) => s !== slug);
    manifest.waiting = (manifest.waiting || []).filter((s) => s !== slug);
    if (body.live) manifest.board.push(slug);
    else manifest.waiting.push(slug);
  }

  if (body.board) {
    // only accept a permutation of what already exists, never a new list
    const live = new Set(manifest.board);
    const next = body.board.filter((s) => live.has(s));
    for (const s of manifest.board) if (!next.includes(s)) next.push(s);
    manifest.board = next;
  }

  if (body.slug) {
    const model = manifest.models[body.slug];
    if (!model) return NextResponse.json({ error: "Unknown model" }, { status: 404 });
    if (body.photos) {
      const known = new Set(model.photos);
      const next = body.photos.filter((p) => known.has(p));
      for (const p of model.photos) if (!next.includes(p)) next.push(p);
      model.photos = next;
    }
    if (typeof body.full_name === "string") model.full_name = body.full_name.slice(0, 120);
    // dates are stamped by a button, so only ever accept a plain YYYY-MM-DD
    const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (body.last_check_in !== undefined) {
      if (body.last_check_in === null) delete model.last_check_in;
      else if (isDate(body.last_check_in)) model.last_check_in = body.last_check_in;
    }
    if (body.last_test_shoot !== undefined) {
      if (body.last_test_shoot === null) delete model.last_test_shoot;
      else if (isDate(body.last_test_shoot)) model.last_test_shoot = body.last_test_shoot;
    }
  }

  try {
    await writeManifest(manifest);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, manifest });
}
