/**
 * Where "Back to ..." on the casting form should go, worked out once the casting has loaded.
 *
 * The form is reached from our own casting boards, from nicepeople.au, and from
 * Instagram or a DM. Only the first two have somewhere to go back to:
 *
 * - Our boards are Next.js <Link>s, so arriving from one is a client-side navigation
 *   that never sets document.referrer. The board writes its path to sessionStorage
 *   instead (BoardVisitMarker, key np_board_path). That value lasts for the whole tab,
 *   so it is only trusted when this page was reached inside the app in this document,
 *   or when the referrer itself is one of our boards. A casting opened later from
 *   Instagram in the same tab no longer inherits an old board visit.
 * - nicepeople.au is a different site, so the browser sends its origin as the referrer.
 * - A public casting never links to the unlisted private board.
 *
 * Whatever is found is remembered for this casting in this tab, so a reload keeps it.
 */
export type BackLink = { href: string; label: string };

const BOARD_KEY = "np_board_path";
const rememberKey = (slug: string) => `np_back_link_${slug}`;

function readBoardPath(): string | null {
  try {
    const raw = sessionStorage.getItem(BOARD_KEY);
    if (!raw) return null;
    // Also accept a JSON { path } value, should the marker ever store more.
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as { path?: unknown };
      return typeof parsed.path === "string" ? parsed.path : null;
    }
    return raw;
  } catch {
    return null;
  }
}

function boardLink(path: string, visibility: string | undefined): BackLink | null {
  if (!path.startsWith("/castings")) return null;
  const href = path.startsWith("/castings/private") && visibility === "private" ? "/castings/private" : "/castings";
  return { href, label: "Back to castings" };
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function resolveBackLink(slug: string, visibility: string | undefined): BackLink | null {
  if (typeof window === "undefined") return null;

  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const firstUrl = nav ? safeUrl(nav.name) : null;
  // This document started on another page of the app and got here by a client-side navigation.
  const cameInApp = !!firstUrl && firstUrl.origin === location.origin && firstUrl.pathname !== location.pathname;
  const ref = document.referrer ? safeUrl(document.referrer) : null;

  let found: BackLink | null = null;
  if (cameInApp) {
    const board = readBoardPath();
    found = board ? boardLink(board, visibility) : null;
  } else if (ref && ref.origin === location.origin && !ref.pathname.startsWith("/auth/")) {
    found = boardLink(ref.pathname, visibility);
  } else if (ref && ref.hostname.replace(/^www\./, "") === "nicepeople.au") {
    found = { href: "https://nicepeople.au", label: "Back to nicepeople.au" };
  } else if (
    (nav && (nav.type === "reload" || nav.type === "back_forward")) ||
    (ref && ref.origin === location.origin && ref.pathname.startsWith("/auth/"))
  ) {
    // A reload, or coming back from Google sign-in, loses the in-app trail,
    // so use what we worked out on the first visit.
    try {
      const saved = sessionStorage.getItem(rememberKey(slug));
      if (saved) found = JSON.parse(saved) as BackLink;
    } catch {
      found = null;
    }
  }

  try {
    if (found) sessionStorage.setItem(rememberKey(slug), JSON.stringify(found));
    else sessionStorage.removeItem(rememberKey(slug));
  } catch {
    // Private browsing can throw. The link is a convenience.
  }
  return found;
}
