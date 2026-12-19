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

/*
 * Going back to the board, rather than opening it again.
 *
 * When the board is the page right behind this one, "Back to castings" (and the logo,
 * and "See other castings" after applying) step back to it like the browser's Back:
 * the same board, at the same scroll, with no extra page in the history. Otherwise
 * they open it as a new page, as before.
 *
 * The Navigation API (Chrome, Edge, Safari 26.2+) says what's behind. Without it, the
 * board notes which casting was tapped (noteBoardExit) and the casting marks its own
 * history entry when it opens from that tap (markArrival). The mark stays with the
 * entry, so it still holds after a reload, Back and Forward.
 */

const EXIT_KEY = "np_board_exit";
/** On the casting's history entry (and the form's own step entries above it): the board right behind it. */
export const FROM_BOARD = "npFromBoard";

type NavEntry = { url: string | null; index: number };
type NavLike = { currentEntry: NavEntry | null; entries(): NavEntry[] };

function navigationApi(): NavLike | null {
  const nav = (window as unknown as { navigation?: NavLike }).navigation;
  return nav && typeof nav.entries === "function" && nav.currentEntry ? nav : null;
}

/** The board, when a casting card is tapped. */
export function noteBoardExit(from: string, to: string) {
  try {
    sessionStorage.setItem(EXIT_KEY, JSON.stringify({ from, to, at: Date.now() }));
  } catch {
    // Private browsing can throw. The link then just opens the board.
  }
}

// When the form last sent the person back to a board. The board comes back straight away,
// so the second tap of a double tap on "Back to castings" would land on whatever casting
// is now under the finger: the board lets that tap go (see BoardExitMark).
let boardReturnAt = -Infinity;

/** The casting, as it heads back to a board. */
export function noteBoardReturn() {
  boardReturnAt = performance.now();
}

/** The board: whether a tap now is most likely the rest of a double tap from the casting. */
export function justReturnedToBoard() {
  return performance.now() - boardReturnAt < 600;
}

/** The casting, when it opens: marks its entry if it was opened by a tap on the board. */
export function markArrival() {
  if (typeof window === "undefined" || navigationApi()) return;
  try {
    const raw = sessionStorage.getItem(EXIT_KEY);
    if (!raw) return;
    sessionStorage.removeItem(EXIT_KEY);
    const exit = JSON.parse(raw) as { from?: unknown; to?: unknown; at?: unknown };
    if (
      typeof exit.from !== "string" ||
      exit.to !== window.location.pathname ||
      typeof exit.at !== "number" ||
      Date.now() - exit.at > 15000 ||
      window.history.state?.[FROM_BOARD]
    ) {
      return;
    }
    window.history.replaceState({ ...window.history.state, [FROM_BOARD]: exit.from }, "");
  } catch {
    // Without the mark the link opens the board as a new page.
  }
}

/**
 * How many steps back the board at `href` is, skipping the form's own entries (its
 * steps and open dialogs share this address). 0 when it isn't right behind this page.
 */
export function stepsBackTo(href: string): number {
  if (typeof window === "undefined" || !href.startsWith("/")) return 0;
  const nav = navigationApi();
  if (nav) {
    const list = nav.entries();
    const here = nav.currentEntry!.index;
    let i = here - 1;
    while (i >= 0 && sameAddress(list[i]?.url)) i--;
    const url = i >= 0 && list[i]?.url ? safeUrl(list[i].url!) : null;
    return url && url.origin === location.origin && url.pathname === href ? here - i : 0;
  }
  const state = window.history.state;
  if (state?.[FROM_BOARD] !== href) return 0;
  // Past the form's own entries (one for each step it has moved on to) and the casting's.
  const depth = typeof state.npFormDepth === "number" ? state.npFormDepth : state.npFormStep ? 1 : 0;
  return depth + 1;
}

function sameAddress(url: string | null | undefined) {
  const u = url ? safeUrl(url) : null;
  return !!u && u.origin === location.origin && u.pathname === location.pathname;
}
