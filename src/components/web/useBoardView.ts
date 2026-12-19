"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { overlayEntryState } from "@/components/ui/overlayHistory";

/*
 * What the Website board is showing (tab, search, Needs attention, open people),
 * kept in the address and in history, so Back, Forward and a reload behave the
 * way they do on any other page:
 *
 * - Switching tab and opening someone make a new history entry, so Back closes
 *   the person you opened last, then the one before, then goes back to the tab
 *   you were on, and only then leaves the page.
 * - Typing a search and turning Needs attention on or off just update the
 *   address (a search only once typing pauses).
 * - Closing someone with their own control (the row, Escape) steps back off the
 *   entries that only opened them, the same way a dialog's X does. Someone closed
 *   by hand doesn't come back when Back passes an older entry that had them open.
 * - One press of Back always does something, straight away: entries with nothing
 *   left to show are jumped over in one step, not walked one at a time (each step
 *   is a separate trip through the browser, slow in Chrome). For that, what each
 *   entry shows is noted in sessionStorage, by its place in this visit's entries.
 * - Each entry remembers its scroll position: Back, Forward, a reload and coming
 *   back from another page put you where you were.
 *
 *   /admin/website?tab=pending&q=isla&attention=1&open=isla,leo
 */

export type BoardTab = "live" | "waiting";
export type BoardView = { tab: BoardTab; q: string; attention: boolean; open: string[] };

const PATH = "/admin/website";
/** Our mark on each history entry of the board. */
const KEY = "npWeb";
const SCROLL_KEY = "np-website-scroll";
const CLOSED_KEY = "np-website-closed";
/** What each entry of each visit shows, by its place: { [run]: [{ s: address, q: seq }] }. */
const RUNS_KEY = "np-website-runs";
/** Next's own copy of the page, kept in each history entry. */
const NEXT_TREE = "__PRIVATE_NEXTJS_INTERNALS_TREE";

/** id: this entry, for its scroll. pos: how far along this visit's entries it is.
 *  seq: when it was last written. run: this visit (the entries made since arriving). */
type Entry = { id: string; pos: number; seq: number; run?: string };
/** What an entry shows: its address, and when it was written. */
type Known = { s: string; q: number };
type Run = (Known | null)[];

const EMPTY: BoardView = { tab: "live", q: "", attention: false, open: [] };

let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1));
const newId = () => Math.random().toString(36).slice(2, 10);

export function readView(search: string): BoardView {
  const p = new URLSearchParams(search);
  const open = (p.get("open") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    tab: p.get("tab") === "pending" ? "waiting" : "live",
    q: p.get("q") || "",
    attention: p.get("attention") === "1",
    open: [...new Set(open)],
  };
}

export function viewSearch(v: BoardView) {
  const parts: string[] = [];
  if (v.tab === "waiting") parts.push("tab=pending");
  const q = v.q.trim();
  if (q) parts.push(`q=${encodeURIComponent(q)}`);
  if (v.attention) parts.push("attention=1");
  if (v.open.length) parts.push(`open=${v.open.map(encodeURIComponent).join(",")}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const sameView = (a: BoardView, b: BoardView) =>
  a.tab === b.tab && a.q.trim() === b.q.trim() && a.attention === b.attention && sameSet(a.open, b.open);

function readEntry(): Entry | null {
  const e = window.history.state?.[KEY];
  return e && typeof e === "object" && typeof e.id === "string" && typeof e.pos === "number" ? e : null;
}

function readJSON<T extends object>(key: string): T {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || "{}");
    return v && typeof v === "object" ? v : ({} as T);
  } catch {
    return {} as T;
  }
}
/** Keeps the last `keep` keys: the newest are written last. */
function writeJSON(key: string, map: Record<string, unknown>, keep: number) {
  try {
    sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(map).slice(-keep))));
  } catch {}
}
const readMap = (key: string) => readJSON<Record<string, number>>(key);

function saveScroll(id: string, y: number) {
  const map = readMap(SCROLL_KEY);
  delete map[id];
  map[id] = Math.round(y);
  writeJSON(SCROLL_KEY, map, 80);
}

/** This visit's entries, by place (null: not known). */
function runOf(e: Entry | null): Run | null {
  if (!e?.run) return null;
  const list = readJSON<Record<string, Run>>(RUNS_KEY)[e.run];
  return Array.isArray(list) ? list : null;
}
/** Note what an entry shows. `cut`: entries after it are gone (a new entry, or the board left from here). */
function remember(e: Entry, search: string | null, { cut = false } = {}) {
  if (!e.run) return;
  const runs = readJSON<Record<string, Run>>(RUNS_KEY);
  const list: Run = Array.isArray(runs[e.run]) ? runs[e.run].slice(0, cut ? e.pos + 1 : undefined) : [];
  while (list.length <= e.pos) list.push(null);
  if (search !== null) list[e.pos] = { s: search, q: e.seq };
  delete runs[e.run];
  runs[e.run] = list;
  writeJSON(RUNS_KEY, runs, 6);
}

/** What an entry shows now: its address, less anyone closed by hand since it was written. */
function shown(k: Known, closedAt: Record<string, number>): BoardView {
  const v = readView(k.s);
  return { ...v, open: v.open.filter((s) => !((closedAt[s] ?? -1) > k.q)) };
}
/** From `pos`, how far down the entries below go on showing `v`: the lowest one that does. */
function lowestShowing(list: Run, pos: number, v: BoardView, closedAt: Record<string, number>) {
  let p = pos;
  while (p > 0) {
    const k = list[p - 1];
    if (!k || !sameView(shown(k, closedAt), v)) break;
    p--;
  }
  return p;
}
/**
 * Where Back or Forward should go on to, from an entry that shows the same as the screen:
 * the nearest entry that shows something else (going back, the lowest of the entries
 * that show that same thing, so the next Back moves on straight away too). Off the
 * bottom of the list: -1. Past the top: list.length. Null: not known.
 */
function landingFor(list: Run, pos: number, dir: number, now: BoardView, closedAt: Record<string, number>) {
  for (let p = pos + dir; p >= 0 && p < list.length; p += dir) {
    const k = list[p];
    if (!k) return null;
    const v = shown(k, closedAt);
    if (!sameView(v, now)) return dir < 0 ? lowestShowing(list, p, v, closedAt) : p;
  }
  return dir < 0 ? -1 : list.length;
}

/*
 * Back or Forward onto an entry made before a reload. Every entry carries Next's own copy
 * of the page, and one made before the reload holds the copy from before it. Next swaps
 * copies by loading the whole page again, though here they differ only by the address
 * they were loaded at, and the board reads that from the address itself. So the entry is
 * given the copy Next already has. Added as this file loads, ahead of Next's own listener.
 */
let boardTree: unknown = null;
/**
 * A Back or Forward is being handled right now. Next takes the board away inside its own
 * popstate listener, before the board's listener hears it, so without this the board
 * couldn't tell being left by Back (its later entries are still there, for Forward) from
 * being left by a link. In Chrome Next's listener even runs before the one below, but the
 * board is taken away while the event is still the current one.
 */
let traversing = false;
const inTraverse = () => traversing || (window as { event?: Event }).event?.type === "popstate";
function keepNextTree(e: PopStateEvent) {
  traversing = true;
  window.setTimeout(() => (traversing = false), 0);
  const st = e.state as Record<string, unknown> | null;
  if (!boardTree || window.location.pathname !== PATH || !st || typeof st !== "object") return;
  if (!st[KEY] || !st.__NA || !st[NEXT_TREE] || JSON.stringify(st[NEXT_TREE]) === JSON.stringify(boardTree)) return;
  st[NEXT_TREE] = boardTree;
  try {
    // With Next's mark (__NA), so Next writes it as it is.
    window.history.replaceState({ ...window.history.state, [NEXT_TREE]: boardTree }, "");
  } catch {}
}
if (typeof window !== "undefined") {
  // One listener per page load: a hot reload of this file swaps it.
  const holder = window as unknown as { __npWebKeepTree?: (e: PopStateEvent) => void };
  if (holder.__npWebKeepTree) window.removeEventListener("popstate", holder.__npWebKeepTree, true);
  holder.__npWebKeepTree = keepNextTree;
  window.addEventListener("popstate", keepNextTree, true);
}

/**
 * The board's view, in the address and history. `ready` is false until the board
 * has loaded: a scroll position is only put back once the rows are there.
 *
 *   const { view, setView } = useBoardView(!!manifest);
 *   setView({ tab: "waiting" }, { push: true });     // a new entry
 *   setView({ q: "isla" });                          // the same entry
 *   setView({ open: [] }, { closed: ["isla"] });     // closed by hand
 */
export function useBoardView(ready: boolean) {
  const [view, setViewState] = useState<BoardView>(() =>
    typeof window === "undefined" || window.location.pathname !== PATH ? EMPTY : readView(window.location.search)
  );
  const viewRef = useRef(view);
  const entryRef = useRef<Entry | null>(null);
  /** A quiet step through our own entries (the view is already on screen), and its time limit. */
  const stepping = useRef<number | null>(null);
  /** A jump over entries with nothing to show, on its way (its landing is shown as usual). */
  const jumping = useRef<number | null>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  /** Landings in a row with nothing to show, after a jump: a guard against going round in circles. */
  const skips = useRef(0);
  /** A scroll position to put back once the rows for it are on screen. */
  const pendingScroll = useRef<number | null>(null);
  /** People closed by hand, and when: older entries that had them open don't reopen them. */
  const closedAt = useRef<Record<string, number>>({});
  /** The board was left by Back or Forward (its later entries are still there). */
  const leftByTraverse = useRef(false);
  const readyRef = useRef(ready);
  useEffect(() => {
    readyRef.current = ready;
  });

  const replaceEntry = useCallback((search: string, { keepSeq = false } = {}) => {
    const cur = readEntry() ?? entryRef.current ?? { id: newId(), pos: 0, seq: 0, run: newId() };
    const e: Entry = { ...cur, seq: keepSeq ? cur.seq : nextSeq() };
    try {
      // overlayEntryState keeps a dialog's mark if one is open on this entry.
      window.history.replaceState({ ...overlayEntryState(), [KEY]: e }, "", PATH + search);
    } catch {
      /* Safari refuses a burst of history calls: the address just lags */
    }
    entryRef.current = e;
    remember(e, search);
  }, []);

  /** A quiet step back or forward through our own entries: the screen already shows where it lands. */
  const stepQuietly = useCallback(
    (delta: number) => {
      stepping.current = window.setTimeout(() => {
        // It never landed (the browser ignored it): just write the address.
        stepping.current = null;
        replaceEntry(viewSearch(viewRef.current));
      }, 1000);
      window.history.go(delta);
    },
    [replaceEntry]
  );

  const flushSearch = useCallback(() => {
    if (searchTimer.current === undefined) return;
    window.clearTimeout(searchTimer.current);
    searchTimer.current = undefined;
  }, []);

  /** Put the address (and history) in step with the view on screen. */
  const write = useCallback(
    (before: BoardView, next: BoardView, push: boolean) => {
      if (window.location.pathname !== PATH) return;
      const search = viewSearch(next);
      const here = window.location.search;
      // A step back is on its way: the address catches up when it lands.
      if (stepping.current !== null) return;
      // A search still waiting to be written goes in first, under anything new.
      const typing = searchTimer.current !== undefined;
      flushSearch();
      if (search === here) return;
      const cur = readEntry();
      if (push) {
        const prev = viewSearch(before);
        if (typing && prev !== here) replaceEntry(prev);
        if (entryRef.current) saveScroll(entryRef.current.id, window.scrollY);
        const base = readEntry() ?? entryRef.current;
        const e: Entry = { id: newId(), pos: (base?.pos ?? 0) + 1, seq: nextSeq(), run: base?.run ?? newId() };
        try {
          window.history.pushState({ [KEY]: e }, "", PATH + search);
          entryRef.current = e;
          remember(e, search, { cut: true });
        } catch {
          replaceEntry(search);
        }
        return;
      }
      // The entries below show exactly this (someone was just closed): step back onto the
      // lowest of them, like a dialog's X, so Back then goes straight to something else.
      // Not from a dialog's entry (an editor with unsaved details): the step would close it.
      const list = overlayEntryState() === null ? runOf(cur) : null;
      if (cur && list) {
        const to = lowestShowing(list, cur.pos, next, closedAt.current);
        if (to < cur.pos) {
          stepQuietly(to - cur.pos);
          return;
        }
      }
      const onlySearch =
        before.tab === next.tab && before.attention === next.attention && before.open.join() === next.open.join();
      if (onlySearch) {
        // Typing: write the address once it pauses, not on every key.
        searchTimer.current = window.setTimeout(() => {
          searchTimer.current = undefined;
          if (stepping.current === null && window.location.pathname === PATH) {
            const s = viewSearch(viewRef.current);
            if (s !== window.location.search) replaceEntry(s);
          }
        }, 350);
        return;
      }
      replaceEntry(search);
    },
    [flushSearch, replaceEntry, stepQuietly]
  );

  const setView = useCallback(
    (patch: Partial<BoardView>, how: { push?: boolean; closed?: string[] } = {}) => {
      const before = viewRef.current;
      const next = { ...before, ...patch };
      if (how.closed?.length) {
        const at = nextSeq();
        for (const slug of how.closed) closedAt.current[slug] = at;
        writeJSON(CLOSED_KEY, closedAt.current, 200);
      }
      viewRef.current = next;
      setViewState(next);
      write(before, next, !!how.push);
    },
    [write]
  );

  // Arriving: mark this entry, and take over scroll restoration (the board loads
  // after the browser would have restored it, so it always landed at the top).
  useEffect(() => {
    if (window.location.pathname !== PATH) return;
    const before = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    closedAt.current = readMap(CLOSED_KEY);
    leftByTraverse.current = false;
    // The copy of the page Next has now (see keepNextTree).
    boardTree = window.history.state?.[NEXT_TREE] ?? null;
    let e = readEntry();
    if (e) {
      // Back, Forward or a reload onto an entry of ours: put its scroll back.
      const y = readMap(SCROLL_KEY)[e.id];
      if (typeof y === "number") pendingScroll.current = y;
      if (!runOf(e)?.[e.pos]) remember(e, window.location.search);
    } else {
      e = { id: newId(), pos: 0, seq: nextSeq(), run: newId() };
      try {
        // Spread what's there: on a fresh load this runs before Next has wrapped the history
        // calls, and without its marks a later Back onto this entry reloads the whole page.
        window.history.replaceState({ ...window.history.state, ...overlayEntryState(), [KEY]: e }, "");
      } catch {}
      remember(e, window.location.search, { cut: true });
    }
    entryRef.current = e;

    let timer: number | undefined;
    // The last position, read as it happens: by the time the page is left for
    // another one, that page may already have put the window back at the top.
    let lastY: number | null = null;
    const save = () => {
      window.clearTimeout(timer);
      timer = undefined;
      // Not while the board is still loading: that's the top of an empty page.
      if (lastY !== null && entryRef.current && readyRef.current && pendingScroll.current === null) {
        saveScroll(entryRef.current.id, lastY);
      }
      lastY = null;
    };
    const onScroll = () => {
      lastY = window.scrollY;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 150);
    };
    const onHide = () => {
      lastY = window.scrollY;
      save();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onHide);
    return () => {
      save();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onHide);
      window.history.scrollRestoration = before;
      boardTree = null;
      // Left for another page from here (a link): the entries after this one are gone.
      const at = entryRef.current;
      if (at && !leftByTraverse.current && !inTraverse() && window.location.pathname !== PATH) remember(at, null, { cut: true });
    };
  }, []);

  // Back and Forward between the board's own entries.
  useEffect(() => {
    const onPop = () => {
      const from = entryRef.current;
      // Where we were on the entry we just left (scroll restoration is ours, so it hasn't moved).
      if (from && readyRef.current) saveScroll(from.id, window.scrollY);
      if (window.location.pathname !== PATH) {
        // Leaving the board: Next takes it from here.
        leftByTraverse.current = true;
        return;
      }
      window.clearTimeout(searchTimer.current);
      searchTimer.current = undefined;
      const landed = readEntry();
      entryRef.current = landed;

      if (stepping.current !== null) {
        // Our own quiet step. The view is already on screen; the address may need to catch up.
        window.clearTimeout(stepping.current);
        stepping.current = null;
        // More people closed while it was on its way: on down past the entries that only opened them.
        const list = landed && overlayEntryState() === null ? runOf(landed) : null;
        const to = landed && list ? lowestShowing(list, landed.pos, viewRef.current, closedAt.current) : null;
        if (landed && to !== null && to < landed.pos) {
          stepQuietly(to - landed.pos);
          return;
        }
        // Where you are stays put: you closed someone, you didn't go back anywhere.
        const s = viewSearch(viewRef.current);
        if (s !== window.location.search) replaceEntry(s);
        return;
      }
      const ourJump = jumping.current !== null;
      if (ourJump) {
        window.clearTimeout(jumping.current!);
        jumping.current = null;
      }

      let next = readView(window.location.search);
      // Someone closed by hand after this entry was written stays closed.
      const seq = landed?.seq ?? 0;
      const kept = next.open.filter((s) => !((closedAt.current[s] ?? -1) > seq));
      if (kept.length !== next.open.length) {
        next = { ...next, open: kept };
        replaceEntry(viewSearch(next), { keepSeq: true });
      }
      const dir = landed && from && landed.run === from.run ? Math.sign(landed.pos - from.pos) : 0;
      // On a dialog's leftover entry its own code steps off it: leave that alone.
      const dialogEntry = overlayEntryState() !== null;
      const list = landed && !dialogEntry ? runOf(landed) : null;

      // Nothing changes on this entry: carry on the same way, so a press of Back always does something.
      if (sameView(next, viewRef.current) && landed && dir !== 0) {
        skips.current = ourJump ? skips.current + 1 : 0;
        if (skips.current >= 20) return;
        const to = list ? landingFor(list, landed.pos, dir, next, closedAt.current) : null;
        jumping.current = window.setTimeout(() => (jumping.current = null), 1500);
        // Straight there in one step (off the board's first entry: the page before it).
        if (to !== null && to !== landed.pos) window.history.go(to - landed.pos);
        else if (dir < 0) window.history.back();
        else window.history.forward();
        return;
      }
      skips.current = 0;
      viewRef.current = next;
      setViewState(next);
      if (landed) {
        const y = readMap(SCROLL_KEY)[landed.id];
        if (typeof y === "number") pendingScroll.current = y;
      }
      // Going back, and the entries below this one show the same: settle on the lowest of
      // them now, quietly, so the next Back moves on straight away too.
      if (dir < 0 && landed && list) {
        const to = lowestShowing(list, landed.pos, next, closedAt.current);
        if (to < landed.pos) stepQuietly(to - landed.pos);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [replaceEntry, stepQuietly]);

  // Put a remembered scroll position back once its rows are on screen.
  useLayoutEffect(() => {
    if (!ready || pendingScroll.current === null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
  });

  return { view, setView };
}
