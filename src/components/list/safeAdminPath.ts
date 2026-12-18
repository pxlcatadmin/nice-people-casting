/**
 * The ?next= value on /admin, kept only when it is a page inside the admin on
 * this site (/admin/...). Anything else (another site, //host, javascript:,
 * /castings) is ignored, so the sign-in page can't be used to send people elsewhere.
 */
export function safeAdminPath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  const base = "http://same-site.invalid";
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  // The castings list itself needs no redirect.
  if (!url.pathname.startsWith("/admin/")) return null;
  return url.pathname + url.search + url.hash;
}
