import {
  ageFrom,
  fullName,
  parseRoleFromNotes,
  shownPhotos,
  type Status,
  type Submission,
} from "./model";

// ---- Search -----------------------------------------------------------------

/** Lower case, no accents, so "zoe" finds Zoë and "nunez" finds Ñúñez. */
function fold(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Every word typed has to appear in the name, Instagram, email or phone. */
export function matchesSearch(s: Submission, query: string) {
  const words = fold(query).replace(/@/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(
    [fullName(s), s.instagram, s.email, s.phone, (s.phone || "").replace(/\D/g, "")].filter(Boolean).join(" ")
  ).replace(/@/g, " ");
  return words.every((w) => haystack.includes(w));
}

// ---- Sorting ----------------------------------------------------------------

export type SortKey = "name" | "age" | "height" | "experience" | "status";
export type Sort = { key: SortKey; dir: "asc" | "desc" } | null;

const EXPERIENCE_ORDER = ["none", "some", "experienced", "professional"];
const STATUS_ORDER: Status[] = ["new", "shortlisted", "booked", "rejected"];

function sortValue(s: Submission, key: SortKey): string | number | null {
  switch (key) {
    case "name":
      return fold(fullName(s));
    case "age":
      return ageFrom(s.date_of_birth);
    case "height":
      return s.height_cm || null;
    case "experience": {
      const i = EXPERIENCE_ORDER.indexOf(s.experience_level);
      return i === -1 ? null : i;
    }
    case "status":
      return STATUS_ORDER.indexOf(s.status);
  }
}

/** Sorted copy. No sort keeps the order they came in (newest applicant first). Blanks go last. */
export function sortList(list: Submission[], sort: Sort) {
  if (!sort) return list;
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === "string" && typeof vb === "string") return va.localeCompare(vb) * dir;
    return ((va as number) - (vb as number)) * dir;
  });
}

export function parseSort(value: string | null): Sort {
  const m = /^(name|age|height|experience|status)-(asc|desc)$/.exec(value || "");
  return m ? { key: m[1] as SortKey, dir: m[2] as "asc" | "desc" } : null;
}

export function sortParam(sort: Sort) {
  return sort ? `${sort.key}-${sort.dir}` : null;
}

// ---- CSV ----------------------------------------------------------------------

const HEADERS = [
  "First Name", "Last Name", "Role", "Email", "Phone", "Instagram",
  "DOB", "Gender", "Height", "Bust", "Waist", "Hips",
  "Shoe Size", "Hair", "Eyes", "Experience", "Notes",
  "Status", "Admin Notes", "Digitals", "Portfolio", "Self Tape", "Previous Work",
  "Client Photos", "Picked By",
];

/**
 * The same 23 columns as before, holding the same stored values (status
 * "shortlisted", experience "some"), so sheets and scripts built on older
 * exports keep working. Two columns at the end: the photos the client sees,
 * and who picked them. Starts with a byte-order mark so Excel reads accents
 * (Zoë) correctly.
 */
export function buildCsv(list: Submission[], pickedBy: (id: string) => string[]) {
  const rows = list.map((s) => [
    s.first_name, s.last_name, parseRoleFromNotes(s.admin_notes) || "",
    s.email, s.phone, s.instagram,
    s.date_of_birth, s.gender, s.height_cm || "", s.bust_cm || "",
    s.waist_cm || "", s.hips_cm || "", s.shoe_size, s.hair_color,
    s.eye_color, s.experience_level, s.experience_notes, s.status,
    s.admin_notes,
    (s.digis || []).join(" | "),
    (s.portfolio || []).join(" | "),
    s.self_tape_url || "",
    s.previous_work || "",
    shownPhotos(s).join(" | "),
    pickedBy(s.id).join(", "),
  ]);
  const body = [HEADERS, ...rows]
    .map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  return "\uFEFF" + body;
}

/** Today's date where you are, not in UTC: "2026-12-18". */
export function localDate(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before letting go of the file.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugPart(text: string) {
  return fold(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
