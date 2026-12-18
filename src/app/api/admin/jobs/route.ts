import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { cookies } from "next/headers";
import { v4 as uuidv4 } from "uuid";
import { assetConfigError, mergeConfig } from "@/components/list/assetConfig";
import { slugify, slugProblem } from "@/components/list/slug";

function isAuthed(cookieStore: ReturnType<typeof cookies> extends Promise<infer T> ? T : never) {
  const expected = process.env.ADMIN_PASSWORD;
  // Fail closed. Without this, a deploy missing ADMIN_PASSWORD compares
  // undefined to undefined and authorises every request, cookie or not.
  if (!expected) return false;
  return cookieStore.get("admin_auth")?.value === expected;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
/** A message written for the admin, shown as-is in the dialogs. */
const invalid = (error: string) => NextResponse.json({ error }, { status: 400 });
/** Log the real error for us; send a plain message to the page. */
function failed(what: string, err: unknown, message: string) {
  console.error(`[api/admin/jobs] ${what}:`, err);
  return NextResponse.json({ error: message }, { status: 500 });
}

class BadInput extends Error {}

/** A JSON body must be an object ({...}), not null, a list or a bare value. */
function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 10_000;

/** Checks one editable field and returns the value to store. Throws BadInput with a plain message. */
function clean(key: string, value: unknown): unknown {
  switch (key) {
    case "title": {
      const title = typeof value === "string" ? value.trim() : "";
      if (!title) throw new BadInput("Give the casting a title.");
      if (title.length > TITLE_MAX) throw new BadInput(`Keep the title under ${TITLE_MAX} characters.`);
      return title;
    }
    case "description":
      if (value == null) return "";
      if (typeof value !== "string") throw new BadInput("The description isn't valid text.");
      if (value.length > DESCRIPTION_MAX) throw new BadInput("The description is too long.");
      return value;
    case "shoot_date": {
      if (value == null || value === "") return null;
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
        throw new BadInput("Choose a valid shoot date.");
      }
      return value;
    }
    case "status":
      if (value !== "open" && value !== "closed") throw new BadInput("Status must be open or closed.");
      return value;
    case "visibility":
      if (value !== "public" && value !== "private") throw new BadInput("Visibility must be public or private.");
      return value;
    case "type":
      if (value !== "casting" && value !== "registration") throw new BadInput("Type must be casting or registration.");
      return value;
    case "brief_url":
      if (value === null) return null;
      if (typeof value !== "string" || !/^https?:\/\//.test(value)) throw new BadInput("The brief link isn't valid.");
      return value;
    case "asset_config": {
      let raw = value;
      if (typeof raw === "string") {
        try {
          raw = JSON.parse(raw);
        } catch {
          throw new BadInput("The form settings couldn't be read. Try again.");
        }
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadInput("The form settings couldn't be read. Try again.");
      const problem = assetConfigError(mergeConfig(raw));
      if (problem) throw new BadInput(problem);
      return raw;
    }
    case "slug": {
      const slug = typeof value === "string" ? value.trim() : "";
      const problem = slugProblem(slug);
      if (problem) throw new BadInput(problem);
      return slug;
    }
    default:
      throw new BadInput(`“${key}” can't be changed here.`);
  }
}

/** Uploads a brief PDF to storage and returns its public URL. */
async function uploadBrief(file: File) {
  if (file.type && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    throw new BadInput("The brief must be a PDF.");
  }
  const fileName = `briefs/${uuidv4()}.pdf`;
  const { error } = await supabase.storage.from("submissions").upload(fileName, file, { contentType: "application/pdf" });
  if (error) throw error;
  return supabase.storage.from("submissions").getPublicUrl(fileName).data.publicUrl;
}

async function slugTaken(slug: string, exceptId?: string) {
  let query = supabase.from("jobs").select("id").eq("slug", slug).limit(1);
  if (exceptId) query = query.neq("id", exceptId);
  const { data, error } = await query;
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/** Adds -2, -3… until the slug is free (the rule the list has always used). */
async function freeSlug(base: string) {
  const { data, error } = await supabase.from("jobs").select("slug").like("slug", `${base}%`);
  if (error) throw error;
  const taken = new Set((data ?? []).map((j: { slug: string }) => j.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/* ------------------------------------------------------------------ */
/* GET: every casting, newest first                                    */
/* ------------------------------------------------------------------ */

type Stats = { new: number; shortlisted: number; booked: number; rejected: number };

/**
 * Supabase returns at most 1000 rows a request, so big tables are read in pages.
 * The first page also says how many rows there are; the rest are read at once,
 * so a big table takes two round trips, not one per page.
 */
async function readAll<T>(table: string, columns: string): Promise<T[]> {
  const PAGE = 1000;
  const page = (from: number) => supabase.from(table).select(columns, { count: "exact" }).order("id").range(from, from + PAGE - 1);
  const first = await page(0);
  if (first.error) throw first.error;
  const rows = (first.data ?? []) as T[];
  const total = first.count ?? rows.length;
  if (rows.length >= total || rows.length < PAGE) return rows;
  const rest = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE) - 1 }, (_, i) => page((i + 1) * PAGE)),
  );
  for (const r of rest) {
    if (r.error) throw r.error;
    rows.push(...((r.data ?? []) as T[]));
  }
  return rows;
}

type SubRow = { job_id: string; status: string | null; created_at: string };
type LinkRow = { job_id: string; is_active: boolean | null; expires_at: string | null };

/**
 * ?stats=1 (the castings list) adds per-casting counts by status, the newest
 * submission's time and how many client links are live. Other callers get the
 * plain list. If the counts can't be read, the list still loads without them.
 */
export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return unauthorized();

  const wantStats = request.nextUrl.searchParams.get("stats") === "1";
  // The counts are read alongside the list, not after it, so they add no wait.
  const statsRead = wantStats
    ? Promise.all([readAll<SubRow>("submissions", "job_id,status,created_at"), readAll<LinkRow>("share_links", "job_id,is_active,expires_at")])
    : null;
  // Don't let a failed count read go unhandled while the list is still loading.
  statsRead?.catch(() => {});

  const { data, error } = await supabase.from("jobs").select("*, submissions(count)").order("created_at", { ascending: false });
  if (error) return failed("list", error, "Couldn't load castings.");

  if (!statsRead) return NextResponse.json(data);

  try {
    const [subs, links] = await statsRead;
    const stats = new Map<string, Stats & { latest: string | null }>();
    for (const s of subs) {
      const st = stats.get(s.job_id) ?? { new: 0, shortlisted: 0, booked: 0, rejected: 0, latest: null };
      const key = (s.status ?? "new") as keyof Stats;
      if (key in st) st[key]++;
      if (!st.latest || s.created_at > st.latest) st.latest = s.created_at;
      stats.set(s.job_id, st);
    }
    const now = Date.now();
    const activeLinks = new Map<string, number>();
    for (const l of links) {
      if (l.is_active === false) continue;
      if (l.expires_at && Date.parse(l.expires_at) < now) continue;
      activeLinks.set(l.job_id, (activeLinks.get(l.job_id) ?? 0) + 1);
    }
    return NextResponse.json(
      (data ?? []).map((job: { id: string }) => {
        const st = stats.get(job.id);
        return {
          ...job,
          stats: st ? { new: st.new, shortlisted: st.shortlisted, booked: st.booked, rejected: st.rejected } : { new: 0, shortlisted: 0, booked: 0, rejected: 0 },
          latest_submission_at: st?.latest ?? null,
          active_links: activeLinks.get(job.id) ?? 0,
        };
      }),
    );
  } catch (err) {
    console.error("[api/admin/jobs] stats:", err);
    return NextResponse.json(data);
  }
}

/* ------------------------------------------------------------------ */
/* POST: create                                                        */
/* ------------------------------------------------------------------ */

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return unauthorized();

  let fields: Record<string, unknown>;
  let briefFile: File | null = null;
  try {
    if ((request.headers.get("content-type") || "").includes("multipart/form-data")) {
      const form = await request.formData();
      fields = {};
      for (const key of ["title", "type", "description", "shoot_date", "asset_config", "status", "visibility", "slug"]) {
        const v = form.get(key);
        if (typeof v === "string") fields[key] = v;
      }
      const file = form.get("brief");
      if (file instanceof File && file.size > 0) briefFile = file;
    } else {
      const body: unknown = await request.json();
      if (!isObject(body)) return invalid("Couldn't read what was sent. Try again.");
      fields = body;
    }
  } catch {
    return invalid("Couldn't read what was sent. Try again.");
  }

  try {
    const type = fields.type ? clean("type", fields.type) : "casting";
    const insert: Record<string, unknown> = {
      title: clean("title", fields.title),
      type,
      description: clean("description", fields.description),
      shoot_date: clean("shoot_date", fields.shoot_date),
    };
    if (fields.asset_config) insert.asset_config = clean("asset_config", fields.asset_config);
    if (fields.status) insert.status = clean("status", fields.status);
    // Not sent (as for a registration): the database default (public), as before.
    // The castings boards only list type "casting", so a registration never shows there.
    if (fields.visibility) insert.visibility = clean("visibility", fields.visibility);

    if (fields.slug) {
      const slug = clean("slug", fields.slug) as string;
      if (await slugTaken(slug)) return invalid(`Another casting already uses casting.nicepeople.au/${slug}. Choose a different link.`);
      insert.slug = slug;
    } else {
      const base = slugify(insert.title as string);
      if (!base) return invalid("Add some letters or numbers to the title, or choose a link name.");
      insert.slug = await freeSlug(slugProblem(base) ? `${base}-casting` : base);
    }

    if (briefFile) {
      try {
        insert.brief_url = await uploadBrief(briefFile);
      } catch (err) {
        if (err instanceof BadInput) throw err;
        return failed("brief upload", err, "Couldn't upload the PDF brief. Try again, or create the casting without it.");
      }
    }

    const { data, error } = await supabase.from("jobs").insert(insert).select().single();
    if (error) {
      if (error.code === "23505") return invalid("Another casting already uses that link. Choose a different one.");
      return failed("create", error, "Couldn't create the casting.");
    }
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof BadInput) return invalid(err.message);
    return failed("create", err, "Couldn't create the casting.");
  }
}

/* ------------------------------------------------------------------ */
/* PATCH: edit, open/close, public/private                             */
/* ------------------------------------------------------------------ */

const EDITABLE = ["title", "description", "shoot_date", "asset_config", "status", "visibility", "brief_url", "slug"];

export async function PATCH(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return unauthorized();

  let id: unknown;
  let fields: Record<string, unknown> = {};
  let briefFile: File | null = null;
  let removeBrief = false;
  try {
    if ((request.headers.get("content-type") || "").includes("multipart/form-data")) {
      const form = await request.formData();
      id = form.get("id");
      for (const key of EDITABLE) {
        const v = form.get(key);
        if (typeof v === "string") fields[key] = v;
      }
      // The edit form sends an empty title only by mistake; keep the old one (as before).
      if (fields.title === "") delete fields.title;
      const file = form.get("brief");
      if (file instanceof File && file.size > 0) briefFile = file;
      removeBrief = form.get("remove_brief") === "true";
    } else {
      const body: unknown = await request.json();
      if (!isObject(body)) return invalid("Couldn't read what was sent. Try again.");
      ({ id, ...fields } = body);
    }
  } catch {
    return invalid("Couldn't read what was sent. Try again.");
  }
  if (typeof id !== "string" || !id) return invalid("Which casting? The id is missing.");

  try {
    const updates: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) updates[key] = clean(key, value);
    if (typeof updates.slug === "string" && (await slugTaken(updates.slug, id))) {
      return invalid(`Another casting already uses casting.nicepeople.au/${updates.slug}. Choose a different link.`);
    }
    if (removeBrief) updates.brief_url = null;
    if (briefFile) {
      try {
        updates.brief_url = await uploadBrief(briefFile);
      } catch (err) {
        if (err instanceof BadInput) throw err;
        return failed("brief upload", err, "Couldn't upload the PDF brief. Try again.");
      }
    }
    if (Object.keys(updates).length === 0) return invalid("Nothing to change.");

    const { data, error } = await supabase.from("jobs").update(updates).eq("id", id).select().maybeSingle();
    if (error) return failed("update", error, "Couldn't save the casting.");
    if (!data) return NextResponse.json({ error: "That casting doesn't exist any more." }, { status: 404 });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof BadInput) return invalid(err.message);
    return failed("update", err, "Couldn't save the casting.");
  }
}

/* ------------------------------------------------------------------ */
/* DELETE                                                              */
/* ------------------------------------------------------------------ */

export async function DELETE(request: NextRequest) {
  const cookieStore = await cookies();
  if (!isAuthed(cookieStore)) return unauthorized();

  let id: unknown;
  try {
    const body: unknown = await request.json();
    if (!isObject(body)) return invalid("Couldn't read what was sent. Try again.");
    ({ id } = body);
  } catch {
    return invalid("Couldn't read what was sent. Try again.");
  }
  if (typeof id !== "string" || !id) return invalid("Which casting? The id is missing.");

  // Submissions first (they reference the job). Stop if that fails, so we never
  // report a delete that only half happened.
  const { error: subsError } = await supabase.from("submissions").delete().eq("job_id", id);
  if (subsError) return failed("delete submissions", subsError, "Couldn't delete the casting.");

  const { data, error } = await supabase.from("jobs").delete().eq("id", id).select("id");
  if (error) return failed("delete", error, "Couldn't delete the casting.");
  if (!data || data.length === 0) return NextResponse.json({ error: "That casting doesn't exist any more." }, { status: 404 });

  return NextResponse.json({ success: true });
}
