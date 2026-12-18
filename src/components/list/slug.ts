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

/** Links made from a title stop at a word, around this length, so they stay readable. */
const AUTO_MAX = 60;

/** "Summer Swim – Lookbook!" -> "summer-swim-lookbook" (same rule the API has always used, cut at a word if long). */
export function slugify(text: string) {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  if (slug.length <= AUTO_MAX) return slug;
  const cut = slug.slice(0, AUTO_MAX + 1);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 20 ? cut.slice(0, lastDash) : cut.slice(0, AUTO_MAX)).replace(/-$/, "");
}

/** Why a link name can't be used, in words for the admin, or null if it's fine. */
export function slugProblem(slug: string): string | null {
  if (!slug) return "Add a link name, using letters and numbers.";
  if (slug.length > SLUG_MAX) return `Keep the link name under ${SLUG_MAX} characters.`;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "Use lowercase letters, numbers and dashes only.";
  if (RESERVED.has(slug)) return "That link name is used by the site. Try another.";
  return null;
}
