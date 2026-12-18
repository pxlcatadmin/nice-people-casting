/**
 * Shapes and small helpers shared by the job review page (/admin/[jobId])
 * and its parts. No React in here.
 */

export type Status = "new" | "shortlisted" | "booked" | "rejected";

export interface Submission {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  instagram: string;
  date_of_birth: string;
  gender: string;
  height_cm: number | null;
  bust_cm: number | null;
  waist_cm: number | null;
  hips_cm: number | null;
  shoe_size: string;
  hair_color: string;
  eye_color: string;
  experience_level: string;
  experience_notes: string;
  digis: string[];
  portfolio: string[];
  photos: string[];
  // Curated order shown to clients. null = never curated, fall back to
  // digis + portfolio. Hiding removes from here only; digis/portfolio and the
  // storage files are never touched, so anything hidden can be restored.
  display_photos: string[] | null;
  self_tape_url: string;
  previous_work: string;
  status: Status;
  admin_notes: string;
  created_at: string;
  registration_data: Record<string, unknown> | null;
}

export interface AssetConfig {
  digis: { enabled: boolean; required: boolean; min: number; max: number };
  portfolio: { enabled: boolean; required: boolean; max: number };
  self_tape: { enabled: boolean; required: boolean };
}

export interface Job {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  type: string;
  asset_config: AssetConfig;
}

export const STATUSES: { value: Status; label: string; badge: string }[] = [
  { value: "new", label: "New", badge: "badge-neutral" },
  { value: "shortlisted", label: "Shortlisted", badge: "badge-green" },
  { value: "booked", label: "Booked", badge: "badge-blue" },
  { value: "rejected", label: "Rejected", badge: "badge-red" },
];

export function statusMeta(status: string) {
  return STATUSES.find((s) => s.value === status) ?? STATUSES[0];
}

export function fullName(s: Pick<Submission, "first_name" | "last_name">) {
  return `${s.first_name} ${s.last_name}`.trim();
}

/** What the toast says after a status change. */
export function statusMessage(name: string, status: Status) {
  switch (status) {
    case "shortlisted":
      return `Shortlisted ${name}`;
    case "booked":
      return `Booked ${name}`;
    case "rejected":
      return `Rejected ${name}`;
    default:
      return `${name} moved back to New`;
  }
}

// Pulls the role out of admin_notes (the ingest script writes "Role: <name>")
// and collapses Supporting and Hero/Supporting into "Hero" so the talent pool
// has three clear buckets: Hero, Mum, Brother.
// Keep in step with the copy in src/app/api/shortlist/[token]/route.ts: the
// client page groups people with that one, and this page should show the same.
export function parseRoleFromNotes(notes: string | undefined | null): string | null {
  if (!notes) return null;
  const match = notes.match(/Role:\s*([^\n]+)/i);
  if (!match) return null;
  const raw = match[1].trim();
  const lower = raw.toLowerCase();
  if (lower.includes("brother")) return "Brother";
  if (lower.includes("mum") || lower.includes("mother")) return "Mum";
  if (lower.includes("hero") || lower.includes("supporting")) return "Hero";
  return raw;
}

export function roleTheme(role: string | null): { bg: string; text: string; dot: string } {
  switch (role) {
    case "Hero":
      return { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500" };
    case "Mum":
      return { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500" };
    case "Brother":
      return { bg: "bg-sky-50", text: "text-sky-700", dot: "bg-sky-500" };
    default:
      return { bg: "bg-neutral-100", text: "text-neutral-700", dot: "bg-neutral-400" };
  }
}

// ---- Photo curation -------------------------------------------------
// Everything the applicant ever gave us, plus anything an admin added.
export function allPhotos(s: Submission): string[] {
  return [...(s.digis || []), ...(s.portfolio || [])];
}

// What the client actually sees, in order.
export function shownPhotos(s: Submission): string[] {
  return s.display_photos ?? allPhotos(s);
}

// Submitted but currently hidden from the client. Always restorable.
export function hiddenPhotos(s: Submission): string[] {
  const shown = new Set(shownPhotos(s));
  return allPhotos(s).filter((p) => !shown.has(p));
}

// ---- Formatting for the details panel, table and CSV ------------------------

const EXPERIENCE: Record<string, string> = {
  none: "None",
  some: "A little",
  experienced: "Experienced",
  professional: "Professional",
};

/** One short label for the experience level, the same everywhere in admin. */
export function experienceLabel(level: string | null | undefined) {
  if (!level) return "";
  return EXPERIENCE[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
}

/** Parses "2010-04-03" as a local date (no time-zone shift). */
function parseDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole years old today, or null if the date can't be read. */
export function ageFrom(iso: string, today = new Date()): number | null {
  const d = parseDay(iso);
  if (!d) return null;
  let age = today.getFullYear() - d.getFullYear();
  const beforeBirthday =
    today.getMonth() < d.getMonth() || (today.getMonth() === d.getMonth() && today.getDate() < d.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/** "3 Apr 2010", from an ISO date or timestamp. Falls back to the raw text. */
export function formatDay(value: string) {
  if (!value) return "";
  // Plain dates are read as local days; timestamps keep their time zone.
  const d = value.length <= 10 ? parseDay(value) : new Date(value);
  if (!d || Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

/** "3 Apr 2010 · 16" */
export function formatDob(iso: string) {
  if (!iso) return "";
  const age = ageFrom(iso);
  return age === null ? formatDay(iso) : `${formatDay(iso)} · ${age}`;
}

// Previous work is free text ("one link per line" isn't enforced), so only
// real-looking links become links: http(s)://, www., or a bare domain on a
// common ending. Everything else stays plain text.
const LINKY =
  /(https?:\/\/[^\s,]+|www\.[^\s,]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|au|io|co|tv|me|app|dev|uk|nz|ly|be|gl|link|studio|site|art|xyz)(?:\/[^\s,]*)?)/gi;

export type TextPart = { text: string; href?: string };

/** Splits one line of free text into plain parts and links. */
export function linkify(line: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of line.matchAll(LINKY)) {
    const raw = m[0].replace(/[).;:!?'"]+$/, "");
    const start = m.index ?? 0;
    if (start > last) parts.push({ text: line.slice(last, start) });
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    parts.push({ text: raw, href });
    last = start + raw.length;
  }
  if (last < line.length) parts.push({ text: line.slice(last) });
  return parts;
}

/** "tiktok.com/@sam/video/1" from a full link, for showing. */
export function shortUrl(href: string) {
  return href.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

// ---- Share links -------------------------------------------------------------

export interface ClientPick {
  submission_id: string;
  note: string;
  created_at: string;
  /** False once that person is off the client link (back to New or rejected): the client can't see them. */
  on_shortlist: boolean;
}

export interface ShareLink {
  id: string;
  token: string;
  client_name: string;
  is_active: boolean;
  allow_selections: boolean;
  created_at: string;
  expires_at: string | null;
  /** Picks the client can see right now (person still shortlisted or booked). */
  selection_count: number;
  stale_selection_count: number;
  selections: ClientPick[];
}

/** What the client gets when they open the link. Same rules as /api/shortlist. */
export function linkState(link: Pick<ShareLink, "is_active" | "expires_at">, now = new Date()) {
  if (!link.is_active) return "off" as const;
  if (link.expires_at && new Date(link.expires_at) < now) return "expired" as const;
  return "active" as const;
}

export function linkLabel(link: Pick<ShareLink, "client_name">) {
  return link.client_name.trim() || "Untitled link";
}

/**
 * "rowan.k" from "rowan.k", "@rowan.k" (either with a slash at the end) or a
 * link to their profile (instagram.com/rowan.k or instagram.com/@rowan.k, with
 * or without https://, www., a slash at the end or ?...), or from a story link
 * (instagram.com/stories/rowan.k/...). Null if empty, and for anything that
 * isn't a profile: a post, reel, highlight or explore link, another website,
 * or text with spaces. What's saved is never changed, only what's shown.
 */
export function instagramHandle(raw: string | null | undefined): string | null {
  const text = (raw || "").trim();
  if (!text) return null;
  const link = /\binstagram\.com(?:\/([^\s?#]*))?(?=[?#\s]|$)/i.exec(text);
  if (link) {
    const [first = "", second = ""] = (link[1] || "").split("/");
    const page = first.toLowerCase();
    const name = (page === "stories" ? second : first).replace(/^@/, "");
    const notProfile =
      ["p", "reel", "reels", "tv", "explore", "accounts", "direct", "share", "s"].includes(page) ||
      (page === "stories" && name.toLowerCase() === "highlights");
    return !notProfile && /^[A-Za-z0-9._]+$/.test(name) ? name : null;
  }
  const handle = text.replace(/^@+/, "").replace(/\/+$/, "");
  // A slash or colon means a link or a note, not a handle ("-" isn't one either).
  return /[A-Za-z0-9]/.test(handle) && !/[\s/:]/.test(handle) ? handle : null;
}
