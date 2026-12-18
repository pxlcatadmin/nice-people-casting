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
 * "@rowan.k" from "@rowan.k", "rowan.k" or an instagram.com link, the same
 * handle the admin pages show. Empty when there's no usable handle.
 */
export function instagramHandle(raw: string) {
  const handle = handleFrom(raw);
  return handle ? `@${handle}` : "";
}
