import { instagramHandle as handleFrom } from "@/components/job/model";

/** One person on a client's shortlist, as /api/shortlist/[token] returns them. */
export interface ShortlistPerson {
  id: string;
  first_name: string;
  last_name: string;
  instagram: string;
  gender: string;
  height_cm: number | null;
  hair_color: string;
  eye_color: string;
  experience_level: string;
  experience_notes: string;
  photos: string[];
  self_tape_url: string;
  role: string | null;
  /** Booked by the agency for this casting. Still shown, with a tag. */
  booked?: boolean;
  selected: boolean;
  selection_note: string;
}

export interface ShareData {
  job: { title: string; description: string };
  submissions: ShortlistPerson[];
  allow_selections: boolean;
  client_name: string;
}

export function fullName(p: Pick<ShortlistPerson, "first_name" | "last_name">) {
  return `${p.first_name} ${p.last_name}`.trim();
}

/**
 * What to show for what someone typed in Instagram, and where it links:
 * "@rowan.k" (their profile) for a handle or a profile link, the same handle
 * the admin pages show; "Instagram" for a link to a post or reel; and any
 * other website as typed. Null when there's nothing usable (empty, or text
 * with spaces).
 */
export function instagramLink(raw: string): { label: string; href: string } | null {
  const handle = handleFrom(raw);
  if (handle) return { label: `@${handle}`, href: `https://instagram.com/${handle}` };
  const text = raw.trim();
  // A web address: with https://, or a site name followed by a path (linktr.ee/rowan).
  if (/\s/.test(text) || !/^(https?:\/\/\S|[\w-]+(\.[\w-]+)+\/)/i.test(text)) return null;
  const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return { label: /\binstagram\.com\b/i.test(text) ? "Instagram" : text, href };
}

/** The Instagram line on cards and in the picks list (see instagramLink). Empty if none. */
export function instagramHandle(raw: string) {
  return instagramLink(raw)?.label ?? "";
}
