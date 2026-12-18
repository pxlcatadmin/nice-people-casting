/**
 * Public link names for castings (casting.nicepeople.au/<slug>).
 * Shared by the New casting dialog (live preview) and /api/admin/jobs (the real check),
 * so keep it free of React and browser-only code.
 */

export const SLUG_MAX = 80;

/** Top-level paths the site already uses: a casting can't take these. */
const RESERVED = new Set([
  "admin",
  "api",
  "auth",
  "castings",
  "s",
  "_next",
  "favicon.ico",
  "icon.png",
  "apple-icon.png",
  "opengraph-image",
  "robots.txt",
  "sitemap.xml",
]);

/** "Summer Swim – Lookbook!" -> "summer-swim-lookbook" (same rule the API has always used). */
export function slugify(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-$/, "");
}

/** Why a link name can't be used, in words for the admin, or null if it's fine. */
export function slugProblem(slug: string): string | null {
  if (!slug) return "Add a link name, using letters and numbers.";
  if (slug.length > SLUG_MAX) return `Keep the link name under ${SLUG_MAX} characters.`;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "Use lowercase letters, numbers and dashes only.";
  if (RESERVED.has(slug)) return "That link name is used by the site. Try another.";
  return null;
}
