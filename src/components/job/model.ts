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
