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

export interface Measurements {
  height?: string; chest?: string; waist?: string; hips?: string;
  shoe?: string; hair?: string; eyes?: string;
}
export interface WebsiteModel {
  name: string;
  full_name: string;
  photos: string[];
  /** Carried across from their registration, so nothing is retyped. */
  measurements?: Measurements;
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
  /**
   * Pending: not showing on the site. Newly signed models land here, and so
   * does anyone moved off the site. Nothing about them is deleted.
   */
  waiting?: string[];
  /** Signings deliberately dismissed from the "not set up yet" prompt. */
  dismissed?: string[];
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
/**
 * The board lives in two tables, website_models and website_settings.
 *
 * It used to be a JSON file in Storage, which sits behind a CDN and was served
 * stale, so a saved change could look like it had not saved. Rows have no CDN.
 *
 * Until the migration is applied, this falls back to the old file so nothing
 * breaks in between. Once the tables exist they win, and the fallback can go.
 */
async function readFromStorage(): Promise<Manifest> {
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
  if (res.status === 404) return { version: 1, board: [], models: {} };
  if (!res.ok) throw new Error(`Could not read the board (${res.status}). Nothing was saved.`);
  const m = (await res.json()) as Manifest;
  if (!Array.isArray(m.board) || typeof m.models !== "object" || m.models === null) {
    throw new Error("The board file looks wrong. Nothing was saved.");
  }
  return m;
}

/** True once the migration has been applied. */
async function tablesExist(): Promise<boolean> {
  const { error } = await supabase.from("website_settings").select("id").limit(1);
  return !error;
}

async function readManifest(): Promise<Manifest> {
  if (!(await tablesExist())) return readFromStorage();

  const [{ data: rows, error: e1 }, { data: settings, error: e2 }] = await Promise.all([
    supabase.from("website_models").select("*"),
    supabase.from("website_settings").select("*").eq("id", 1).single(),
  ]);
  if (e1) throw new Error(`Could not read the board: ${e1.message}. Nothing was saved.`);
  if (e2) throw new Error(`Could not read the board: ${e2.message}. Nothing was saved.`);

  const models: Record<string, WebsiteModel> = {};
  const live: { slug: string; position: number }[] = [];
  const pending: string[] = [];

  for (const r of rows || []) {
    models[r.slug] = {
      name: r.slug,
      full_name: r.full_name || r.slug,
      photos: (r.photos as string[]) || [],
      measurements: (r.measurements as Measurements) || {},
      ...(r.last_check_in ? { last_check_in: r.last_check_in as string } : {}),
      ...(r.last_test_shoot ? { last_test_shoot: r.last_test_shoot as string } : {}),
    };
    if (r.position === null || r.position === undefined) pending.push(r.slug);
    else live.push({ slug: r.slug, position: r.position as number });
  }
  live.sort((a, b) => a.position - b.position || a.slug.localeCompare(b.slug));
  pending.sort();

  return {
    version: settings.version,
    published_version: settings.published_version,
    board: live.map((x) => x.slug),
    waiting: pending,
    dismissed: (settings.dismissed as string[]) || [],
    models,
  };
}

/**
 * Write the whole board back.
 *
 * `basedOn` is the version the caller read. If someone else has saved since,
 * the write is refused rather than silently overwriting their change.
 */
async function writeManifest(m: Manifest, basedOn?: number) {
  if (m.board.length === 0 && (m.waiting || []).length === 0 && Object.keys(m.models).length === 0) {
    throw new Error("Refusing to save an empty board.");
  }

  if (!(await tablesExist())) {
    m.version = (m.version || 0) + 1;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(MANIFEST, new Blob([JSON.stringify(m, null, 1)], { type: "application/json" }), {
        upsert: true,
        contentType: "application/json",
        cacheControl: "no-store",
      });
    if (error) throw new Error(`Could not save the board: ${error.message}`);
    return m;
  }

  const expected = basedOn ?? m.version ?? 0;
  const { data: bumped, error: vErr } = await supabase
    .from("website_settings")
    .update({ version: expected + 1, dismissed: m.dismissed || [] })
    .eq("id", 1)
    .eq("version", expected)          // compare-and-swap: only one writer wins
    .select("version");
  if (vErr) throw new Error(`Could not save the board: ${vErr.message}`);
  if (!bumped?.length) {
    throw new Error("Someone else saved a change first. Your screen has been refreshed.");
  }

  const rows = Object.entries(m.models).map(([slug, model]) => {
    const pos = m.board.indexOf(slug);
    return {
      slug,
      full_name: model.full_name || slug,
      position: pos === -1 ? null : pos,
      photos: model.photos || [],
      measurements: model.measurements || {},
      last_check_in: model.last_check_in || null,
      last_test_shoot: model.last_test_shoot || null,
    };
  });
  const { error: uErr } = await supabase.from("website_models").upsert(rows, { onConflict: "slug" });
  if (uErr) throw new Error(`Could not save the board: ${uErr.message}`);

  const keep = new Set(Object.keys(m.models));
  const { data: all } = await supabase.from("website_models").select("slug");
  const gone = (all || []).map((r) => r.slug).filter((s) => !keep.has(s));
  if (gone.length) await supabase.from("website_models").delete().in("slug", gone);

  m.version = expected + 1;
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

  // Who has actually signed a talent agreement but is not set up here yet.
  //
  // Sourced from submissions with registration_data.agreement_signed, NOT from
  // job titles: a job is created when the contract is SENT, so titles include
  // people who never signed. The submission also carries the real name (the job
  // said "Alice Miculan", the person is Li Miculan) plus their photos and
  // measurements.
  const dismissed = new Set((manifest.dismissed || []).map((d) => d.toLowerCase()));
  const knownKeys = new Set<string>();
  for (const [slug, m] of Object.entries(manifest.models)) {
    knownKeys.add(slug.toLowerCase());
    const full = (m.full_name || "").trim().toLowerCase();
    if (full) {
      knownKeys.add(full);
      for (const part of full.split(/\s+/)) if (part.length > 2) knownKeys.add(part);
    }
  }

  const { data: signed } = await supabase
    .from("submissions")
    .select("id, first_name, last_name, digis, portfolio, photos, created_at, registration_data")
    .eq("registration_data->>agreement_signed", "true")
    .order("created_at", { ascending: false })
    .limit(200);

  const seen = new Set<string>();
  const newSignings: {
    id: string; name: string; signed_on: string; days: number; photos: number;
  }[] = [];

  for (const r of signed || []) {
    const name = `${(r.first_name || "").trim()} ${(r.last_name || "").trim()}`.replace(/\s+/g, " ").trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key) || dismissed.has(key)) continue;
    if (!/[a-z]{2}/i.test(name.replace(/\s/g, "")) || /^\d/.test(name)) continue;  // "1a 1a" and friends

    // already on the site under any of: slug, full name, first name, surname
    const parts = key.split(" ").filter((x) => x.length > 2);
    if (knownKeys.has(key) || parts.some((x) => knownKeys.has(x))) continue;

    seen.add(key);
    // The same photo is often in more than one list, and adding someone brings
    // across at most 40, so count what adding them would actually bring.
    const photos = Math.min(
      40,
      new Set([...(r.digis || []), ...(r.portfolio || []), ...(r.photos || [])]).size,
    );
    newSignings.push({
      id: r.id,
      name,
      signed_on: (r.created_at || "").slice(0, 10),
      days: Math.floor((Date.now() - new Date(r.created_at).getTime()) / 86400000),
      photos,
    });
  }

  return NextResponse.json({ manifest, urls, newSignings });
}

// ---- add photos to a model ----
/**
 * Read the board, apply a change to it, and save — retrying if someone else
 * saved in between.
 *
 * The version is global to the whole board, so ANY concurrent save invalidates
 * ours, even one to a completely unrelated model. Before this, PATCH and DELETE
 * did a single write and gave up on the first collision, which is how one
 * person editing Ailsa while another edited someone else produced "Someone else
 * saved a change first" and silently discarded the edit.
 *
 * Retrying is safe because `apply` runs against a freshly read board every
 * time, so the other person's change is kept and ours goes on top. `apply` must
 * therefore be pure — any storage write or fetch has to happen before the loop,
 * or it will be repeated.
 */
async function saveWithRetry(
  apply: (m: Manifest) => NextResponse | null,
  ok: (m: Manifest) => NextResponse | Promise<NextResponse> = (m) =>
    NextResponse.json({ ok: true, manifest: m }),
) {
  let lastError = "";
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
    let manifest: Manifest;
    try {
      manifest = await readManifest();
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 503 });
    }

    const bail = apply(manifest);
    if (bail) return bail;

    try {
      await writeManifest(manifest);
      return await ok(manifest);
    } catch (e) {
      lastError = (e as Error).message;
      if (!isConflict(lastError)) {
        return NextResponse.json({ error: lastError }, { status: 500 });
      }
      await new Promise((r) => setTimeout(r, backoffMs(attempt)));
    }
  }

  // Someone has been saving continuously for the whole retry window. Nothing
  // was written and nothing was lost except this change, so say that plainly
  // rather than claiming the screen was refreshed.
  return NextResponse.json(
    { error: "Someone else is editing the board right now, so this change was not saved. Try again in a moment." },
    { status: 409 },
  );
}

/** A save that lost the compare-and-swap, as opposed to a real failure. */
function isConflict(message: string) {
  return message.includes("Someone else saved");
}

/**
 * Retry pacing for a lost compare-and-swap.
 *
 * The old pacing gave up after 5 tries inside about 1.2 seconds, which two
 * people editing at once exhaust easily. Exponential with jitter, so retries
 * from separate requests spread out instead of colliding again in lockstep.
 */
const RETRY_ATTEMPTS = 12;
function backoffMs(attempt: number) {
  return Math.min(80 * 2 ** attempt, 1200) + Math.floor(Math.random() * 120);
}

/**
 * Undo uploads whose record never got written.
 *
 * Both photo paths have the same hazard: a durable side effect on storage and
 * a separate write to the record. Whichever happens first, a failure in the
 * second leaves the two disagreeing. Delete is ordered so the record goes
 * first; upload cannot be, since the file has to exist before it can be named,
 * so it rolls back instead.
 *
 * Never throws — it runs on a path that is already failing, and the caller's
 * error is the one worth reporting.
 */
async function rollbackUploads(slug: string, files: string[]) {
  if (!files.length) return;
  try {
    const { error } = await supabase.storage
      .from(BUCKET)
      .remove(files.map((f) => `models/${slug}/${f}`));
    if (error) {
      console.error("[website] upload rollback failed, orphans left:", files, error.message);
    }
  } catch (e) {
    console.error("[website] upload rollback threw, orphans left:", files, (e as Error).message);
  }
}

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
    // A second upload for this model can be in flight and have read the same
    // photo count, so a number alone is not unique. These names are internal;
    // the site renames from the manifest order at build time.
    const seq = String(model.photos.length + added.length + 1).padStart(2, "0");
    const base = `${slug}-model-melbourne-${seq}-${crypto.randomUUID().slice(0, 6)}.${ext}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(`models/${slug}/${base}`, file, { upsert: false, contentType: file.type || "image/jpeg" });
    if (error) {
      // Earlier files in this batch are already uploaded. Nothing references
      // them yet, so leaving them makes orphans Joel is billed for while the
      // UI tells him the upload failed. Roll them back.
      await rollbackUploads(slug, added);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    added.push(base);
  }

  // Several uploads can be in flight at once, deliberately: waiting for one
  // photo before choosing the next is miserable. Each merges onto the freshest
  // copy and retries if another landed in between, so they never fight.
  let lastError = "";
  let lostRace = false;
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
    try {
      const fresh = await readManifest();
      const freshModel = fresh.models[slug] || model;
      const merged = [...freshModel.photos];
      for (const f of added) if (!merged.includes(f)) merged.push(f);
      fresh.models[slug] = { ...freshModel, photos: merged };
      // Adding a photo must never put someone on the public site. Going live is
      // always a deliberate press of "make live".
      if (!fresh.board.includes(slug) && !(fresh.waiting || []).includes(slug)) {
        fresh.waiting = [...(fresh.waiting || []), slug];
      }
      await writeManifest(fresh);
      return NextResponse.json({ ok: true, added });
    } catch (e) {
      lastError = (e as Error).message;
      lostRace = isConflict(lastError);
      if (!lostRace) break;
      await new Promise((r) => setTimeout(r, backoffMs(attempt)));
    }
  }

  // Roll back ONLY a genuine failure — a storage error, a bad row, something
  // that means these photos were never going to be recorded.
  //
  // Losing the race is NOT that. The bytes uploaded perfectly; another editor
  // simply saved first. Deleting them here destroyed real photos: two people
  // working the board at once was enough to exhaust the retries, and the
  // uploads went in the bin while the dashboard said "upload failed". Keeping
  // them costs a little unreferenced storage and nothing else, and a later
  // save can adopt them. That is strictly better than losing someone's work.
  if (!lostRace) await rollbackUploads(slug, added);

  return NextResponse.json(
    {
      error: lostRace
        ? "Someone else was saving at the same time, so these photos were not added. Your photos are safe — try adding them again in a moment."
        : lastError || "Could not save those photos.",
      photosKept: lostRace,
    },
    { status: lostRace ? 409 : 500 },
  );
}

// ---- remove one photo, or a whole model ----
export async function DELETE(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const slug = cleanSlug(request.nextUrl.searchParams.get("slug"));
  const file = cleanFile(request.nextUrl.searchParams.get("file"));
  if (!slug) return NextResponse.json({ error: "Bad slug" }, { status: 400 });

  // Files to remove once the record is safely saved. Recomputed on every retry,
  // since a fresh board may list different photos.
  let toDelete: string[] = [];
  let cleanedPhantom = false;

  const apply = (manifest: Manifest): NextResponse | null => {
    toDelete = [];
    cleanedPhantom = false;

    const model = manifest.models[slug];
    if (!model) {
      // The person is already gone, but a stale entry may still be pointing at
      // them. Clean the lists rather than refusing and leaving a phantom row.
      const wasListed =
        manifest.board.includes(slug) || (manifest.waiting || []).includes(slug);
      if (!wasListed) return NextResponse.json({ error: "Unknown model" }, { status: 404 });
      manifest.board = manifest.board.filter((x) => x !== slug);
      manifest.waiting = (manifest.waiting || []).filter((x) => x !== slug);
      cleanedPhantom = true;
      return null;
    }

    // Collect what to delete, but do not touch storage yet.
    //
    // This used to delete the file first and write the record second. When the
    // write then failed — most often losing the version compare-and-swap to a
    // concurrent save — the file was gone and the row still named it. That
    // dangling reference is invisible in the dashboard but corrupts the site:
    // the sync skips photos it cannot download and renames the rest
    // positionally, so every later photo silently shifts up one place. It
    // happened twice, to clara and josephine.
    //
    // Doing it in this order, a failed write destroys nothing, and a failed
    // delete leaves an orphaned file — invisible, harmless and reclaimable.
    if (file) {
      // Already gone from a previous attempt or another editor: nothing to do.
      if (!model.photos.includes(file)) return null;
      toDelete = [`models/${slug}/${file}`];
      model.photos = model.photos.filter((p) => p !== file);
    } else {
      toDelete = model.photos.map((p) => `models/${slug}/${p}`);
      delete manifest.models[slug];
      manifest.board = manifest.board.filter((s) => s !== slug);
      // must clear the not-live list too, or a phantom entry is left pointing at
      // a person who no longer exists
      manifest.waiting = (manifest.waiting || []).filter((s) => s !== slug);
    }
    return null;
  };

  // The storage delete runs only after the record is committed, and only once.
  return saveWithRetry(apply, async () => {
    if (toDelete.length) {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove(toDelete);
      // The record is already correct, so this is not worth failing the request
      // over. Log it so the orphan can be swept later.
      if (rmErr) {
        console.error("[website] record saved but storage delete failed, orphans left:", toDelete, rmErr.message);
      }
    }
    return NextResponse.json(cleanedPhantom ? { ok: true, cleaned: true } : { ok: true });
  });
}

export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as {
    board?: string[];
    live?: boolean;
    /** Pull a signed registration across: photos, measurements and all. */
    createFromSubmission?: string;
    dismiss?: string;
    /** Offer a dismissed signing again (the Undo for dismiss). */
    undismiss?: string;
    slug?: string;
    photos?: string[];
    full_name?: string;
    last_check_in?: string | null;
    last_test_shoot?: string | null;
    measurements?: Measurements;
  };

  // Importing a registration copies files into storage. That side effect must
  // happen exactly once, so it runs here, BEFORE the retry loop, and the loop
  // below only re-applies its result to whatever the board looks like by then.
  let imported: {
    slug: string;
    fullName: string;
    copied: string[];
    /** How many photos there were to bring across, to say if some didn't make it. */
    found: number;
    measurements: Measurements;
  } | null = null;

  if (body.createFromSubmission) {
    let seed: Manifest;
    try {
      seed = await readManifest();
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 503 });
    }

    const { data: sub, error } = await supabase
      .from("submissions")
      .select("first_name, last_name, digis, portfolio, photos, height_cm, bust_cm, waist_cm, hips_cm, shoe_size, hair_color, eye_color")
      .eq("id", body.createFromSubmission)
      .single();
    if (error || !sub) return NextResponse.json({ error: "Could not find that registration." }, { status: 404 });

    const fullName = `${(sub.first_name || "").trim()} ${(sub.last_name || "").trim()}`.replace(/\s+/g, " ").trim();
    const base = (sub.first_name || fullName).toLowerCase().replace(/[^a-z0-9]/g, "");
    let slug = cleanSlug(base) || "";
    if (!slug) return NextResponse.json({ error: "Bad name" }, { status: 400 });
    let n = 2;
    while (seed.models[slug] && seed.models[slug].full_name !== fullName) slug = `${base}${n++}`;

    // digis first: they are the plain, straight-on shots that suit a board photo
    const sourceUrls: string[] = [
      ...((sub.digis as string[]) || []),
      ...((sub.portfolio as string[]) || []),
      ...((sub.photos as string[]) || []),
    ].filter((u, i, a) => a.indexOf(u) === i);

    const copied: string[] = [];
    for (const [i, url] of sourceUrls.slice(0, 40).entries()) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        const name = `${slug}-model-melbourne-${String(i + 1).padStart(2, "0")}.jpg`;
        const { error: upErr } = await supabase.storage
          .from(BUCKET)
          .upload(`models/${slug}/${name}`, buf, {
            upsert: true,
            contentType: res.headers.get("content-type") || "image/jpeg",
          });
        if (!upErr) copied.push(name);
      } catch {
        // one unreachable photo must not stop the rest coming across
      }
    }

    const cm = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : `${v}cm`);
    const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined);
    imported = {
      slug,
      fullName,
      copied,
      found: Math.min(40, sourceUrls.length),
      measurements: {
        height: cm(sub.height_cm),
        chest: cm(sub.bust_cm),
        waist: cm(sub.waist_cm),
        hips: cm(sub.hips_cm),
        shoe: txt(sub.shoe_size),
        hair: txt(sub.hair_color),
        eyes: txt(sub.eye_color),
      },
    };
  }

  /**
   * Apply this request to a manifest. Pure: no storage writes, no fetches, so
   * it is safe to run again on a freshly read board after losing a race.
   * Returns a response to send instead of saving, or null to carry on.
   */
  const apply = (manifest: Manifest): NextResponse | null => {
    // Stop offering someone who should not be here (already on the site under a
    // different name, or not going ahead).
    if (body.dismiss) {
      manifest.dismissed = [...new Set([...(manifest.dismissed || []), body.dismiss.trim()])];
    }
    if (typeof body.undismiss === "string" && body.undismiss.trim()) {
      const name = body.undismiss.trim().toLowerCase();
      manifest.dismissed = (manifest.dismissed || []).filter((d) => d.toLowerCase() !== name);
    }

    if (imported) {
      const { slug, fullName, copied, measurements } = imported;
      const existing = manifest.models[slug];
      manifest.models[slug] = {
        name: slug,
        full_name: fullName || slug,
        // Re-applied against a fresh board, so filter what is already listed:
        // a retry must not add the same imported photo twice.
        photos: [...(existing?.photos || []), ...copied.filter((c) => !(existing?.photos || []).includes(c))],
        measurements,
        ...(existing?.last_check_in ? { last_check_in: existing.last_check_in } : {}),
        ...(existing?.last_test_shoot ? { last_test_shoot: existing.last_test_shoot } : {}),
      };
      if (!manifest.board.includes(slug) && !(manifest.waiting || []).includes(slug)) {
        manifest.waiting = [...(manifest.waiting || []), slug];
      }
      manifest.dismissed = (manifest.dismissed || []).filter(
        (d) => d.toLowerCase() !== fullName.toLowerCase()
      );
    }

    // move between live and not-live. a person with no photos can never go live,
    // because the site would render a profile with nothing on it.
    if (body.slug && typeof body.live === "boolean") {
      const slug = cleanSlug(body.slug);
      const model = slug ? manifest.models[slug] : null;
      if (!slug || !model) return NextResponse.json({ error: "Unknown model" }, { status: 404 });
      if (body.live && model.photos.length === 0) {
        return NextResponse.json(
          { error: `${slug} has no photos yet, so they cannot go live.` },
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
      if (typeof body.full_name === "string") model.full_name = body.full_name.trim().slice(0, 120);
      if (body.measurements && typeof body.measurements === "object") {
        // only the seven fields the site shows, trimmed, blanks removed
        const allowed = ["height", "chest", "waist", "hips", "shoe", "hair", "eyes"] as const;
        const next: Measurements = {};
        for (const k of allowed) {
          const v = body.measurements[k];
          if (typeof v === "string" && v.trim()) next[k] = v.trim().slice(0, 40);
        }
        model.measurements = next;
      }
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

    return null;
  };

  // After adding someone, say who they became and how many photos came across,
  // so the screen can open them and mention any that didn't.
  const added = imported
    ? { slug: imported.slug, photos: imported.copied.length, found: imported.found }
    : undefined;
  return saveWithRetry(apply, (m) => NextResponse.json({ ok: true, manifest: m, ...(added ? { added } : {}) }));
}
