"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { overlayEntryState, useOverlayHistory } from "@/components/ui/overlayHistory";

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
 * - Details typed but not saved: the Back that would close that person (or leave
 *   the board) asks first, and only that one. Until then Back closes whoever was
 *   opened after them as usual. Any Back or Forward that would close them lands,
 *   leaves the screen as it is and asks; after the answer the entries ahead are put
 *   back, so Forward still goes where it went. On the newest entry, or where Back
 *   would leave the board, a step of its own sits on top as well, like a dialog's,
 *   so the Back lands on that and nothing moves (two quick Backs land one entry
 *   further down, which still asks).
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
/** What an entry shows: its address, when it was written, and its id (for its scroll). */
type Known = { s: string; q: number; i?: string };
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
  if (search !== null) list[e.pos] = { s: search, q: e.seq, i: e.id };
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

/**
 * What the next Back does: the people it closes, or it leaves the board. `ahead`: there
 * are entries of this visit ahead of this one (Forward goes somewhere).
 */
type NextBack = { closes: string[]; leaves: boolean; ahead: boolean };
const sameBack = (a: NextBack, b: NextBack) =>
  a.leaves === b.leaves && a.ahead === b.ahead && a.closes.join() === b.closes.join();
function nextBack(e: Entry | null, now: BoardView, closedAt: Record<string, number>): NextBack {
  // Not marked yet: the board was only just arrived at, so Back leaves it.
  if (!e) return { closes: now.open, leaves: true, ahead: false };
  const list = runOf(e);
  const ahead = !!list && list.length > e.pos + 1;
  const to = list ? landingFor(list, e.pos, -1, now, closedAt) : e.pos === 0 ? -1 : null;
  if (to !== null && to < 0) return { closes: now.open, leaves: true, ahead };
  // Not known: Back goes one entry at a time, and the last person opened is the likeliest to go.
  if (to === null || !list?.[to]) return { closes: now.open.slice(-1), leaves: false, ahead };
  const v = shown(list[to]!, closedAt);
  return { closes: now.open.filter((s) => !v.open.includes(s)), leaves: false, ahead };
}

/** How many dialog steps (overlayHistory) are on top of the board's entry where we are. */
function overlayDepth() {
  const m = overlayEntryState()?.npOverlay as { d?: unknown } | undefined;
  return typeof m?.d === "number" ? m.d : 0;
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
/**
 * Before writing an entry: Next copies the one we're on's copy of the page into it, and
 * swaps to that. On an entry last written before this page load (a reload with a question
 * open steps back onto one without the board hearing it, so keepNextTree can't fix it) that
 * copy is from before the reload, and the next click loaded the whole page again. Without a
 * copy, Next keeps the one it has.
 */
function dropOldTree() {
  const st = window.history.state as Record<string, unknown> | null;
  const e = readEntry();
  if (!st || !st.__NA || !st[NEXT_TREE] || !e || e.seq >= performance.timeOrigin) return;
  const rest = { ...st };
  delete rest[NEXT_TREE];
  try {
    // With Next's mark (__NA), so Next writes it as it is.
    window.history.replaceState(rest, "");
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
 *   const { view, setView } = useBoardView(!!manifest, { unsaved, ask });
 *   setView({ tab: "waiting" }, { push: true });     // a new entry
 *   setView({ q: "isla" });                          // the same entry
 *   setView({ open: [] }, { closed: ["isla"] });     // closed by hand
 *
 * `unsaved`: people with details typed but not saved. A Back that would close one of
 * them (or leave the board) calls `ask(them)` instead; the page asks, then calls
 * `finishBack()` (discarded: the Back goes ahead) or `keepView()` (kept: stay put).
 * After a question of the page's own that leaves you on the board, `restoreForward()`
 * puts back the entries ahead that its dialog's entry took the place of.
 */
export function useBoardView(
  ready: boolean,
  { unsaved = [], ask }: { unsaved?: string[]; ask?: (slugs: string[]) => void } = {}
) {
  const [view, setViewState] = useState<BoardView>(() =>
    typeof window === "undefined" || window.location.pathname !== PATH ? EMPTY : readView(window.location.search)
  );
  const viewRef = useRef(view);
  const entryRef = useRef<Entry | null>(null);
  /** A quiet step through our own entries (the view is already on screen), and its time limit. */
  const stepping = useRef<number | null>(null);
  /** Where that quiet step is going (null: not known). */
  const stepGoal = useRef<{ run?: string; pos: number } | null>(null);
  /** A jump over entries with nothing to show, on its way (its landing is shown as usual). */
  const jumping = useRef<number | null>(null);
  /** A step or jump of ours is on its way: nothing else touches history until it lands. */
  const [moving, setMoving] = useState(false);
  /** What the next Back does, for the unsaved-details step. */
  const [back, setBack] = useState<NextBack>(() =>
    typeof window === "undefined" || window.location.pathname !== PATH
      ? { closes: [], leaves: false, ahead: false }
      : nextBack(readEntry(), readView(window.location.search), readMap(CLOSED_KEY))
  );
  /**
   * A Back or Forward that would have closed someone with unsaved details landed, and the
   * screen stayed as it was while they're asked: the entry it landed on, which way it went,
   * and the entry the screen is showing.
   */
  const held = useRef<{ entry: Entry; dir: number; from: Entry | null } | null>(null);
  /** Views shown by Back and Forward so far, to tell whether an answer is still about the same Back. */
  const moves = useRef(0);
  const askedAt = useRef(-1);
  /** Asking about a Back now (until finishBack or keepView). */
  const asking = useRef(false);
  /** The unsaved-details step is taken off for a moment, to come back on top of a new entry. */
  const [paused, setPaused] = useState(false);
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

  /*
   * Details typed but not saved: while the next Back would close one of those people, a
   * step of its own on top, so that Back lands on it and asks with nothing moved. Only
   * then: Back closes anyone opened after them first, as usual. Not while there are
   * entries ahead (its step would take their place, and Forward would stop working):
   * that Back lands and asks instead (see onPop). Always where Back leaves the board,
   * which nothing could stop once it went. Never while a step of ours is on its way,
   * which a new entry would throw off.
   */
  const guarded = useMemo(
    () =>
      moving || paused
        ? []
        : unsaved.filter((s) => back.leaves || (!back.ahead && back.closes.includes(s))),
    [moving, paused, unsaved, back]
  );
  const unsavedRef = useRef(unsaved);
  const guardedRef = useRef(guarded);
  const askRef = useRef(ask);
  useLayoutEffect(() => {
    unsavedRef.current = unsaved;
    guardedRef.current = guarded;
    askRef.current = ask;
  });
  const askFirst = useCallback((slugs: string[]) => {
    askedAt.current = moves.current;
    asking.current = true;
    askRef.current?.(slugs);
  }, []);
  // While it asks, a Back or Forward that would leave the board waits (a second Back that
  // Chrome lines up behind the first lands one entry further down than it, and a long
  // press on Back can go anywhere). Where the browser lets a page stop it, that is.
  useEffect(() => {
    type NavigateEvent = Event & { navigationType?: string; destination?: { url: string } };
    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    if (!nav) return;
    const onNavigate = (ev: Event) => {
      const e = ev as NavigateEvent;
      if (!asking.current || e.navigationType !== "traverse" || !e.cancelable || !e.destination) return;
      try {
        if (new URL(e.destination.url).pathname !== PATH) e.preventDefault();
      } catch {
        /* let it go */
      }
    };
    nav.addEventListener("navigate", onNavigate);
    return () => nav.removeEventListener("navigate", onNavigate);
  }, []);
  const releaseGuard = useOverlayHistory(guarded.length > 0, () => askFirst(guardedRef.current));
  // Back on after a moment, so the step goes on top of the entry that took its place.
  useEffect(() => {
    if (!paused) return;
    const t = window.setTimeout(() => setPaused(false), 0);
    return () => window.clearTimeout(t);
  }, [paused]);

  /** Note what the next Back does, from where we are now. */
  const refreshBack = useCallback(() => {
    const b = nextBack(entryRef.current, viewRef.current, closedAt.current);
    setBack((was) => (sameBack(was, b) ? was : b));
  }, []);

  /**
   * A new entry of ours above the one we're on. If the unsaved-details step is the one on
   * top, this entry takes its place, and the step comes back above it if it's still needed
   * (left under it, the step would throw Back off: it isn't one of the board's entries).
   */
  const putEntry = useCallback(
    (e: Entry, search: string) => {
      dropOldTree();
      if (guardedRef.current.length > 0 && overlayDepth() === 1) {
        window.history.replaceState({ [KEY]: e }, "", PATH + search);
        // Its entry is the board's now: let go of the step straight away. After a question
        // the board steps quietly back through the entries it puts back, and Safari lands that
        // step before React has taken the step off; still on, it would go back on top of where
        // the step landed, which cuts off every entry ahead (Forward then does nothing).
        releaseGuard();
        setPaused(true);
      } else window.history.pushState({ [KEY]: e }, "", PATH + search);
    },
    [releaseGuard]
  );

  const replaceEntry = useCallback((search: string, { keepSeq = false } = {}) => {
    const cur = readEntry() ?? entryRef.current ?? { id: newId(), pos: 0, seq: 0, run: newId() };
    const e: Entry = { ...cur, seq: keepSeq ? cur.seq : nextSeq() };
    try {
      dropOldTree();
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
      setMoving(true);
      const at = overlayEntryState() === null ? readEntry() : null;
      stepGoal.current = at ? { run: at.run, pos: at.pos + delta } : null;
      stepping.current = window.setTimeout(() => {
        // It never landed (the browser ignored it): just write the address.
        stepping.current = null;
        stepGoal.current = null;
        setMoving(false);
        replaceEntry(viewSearch(viewRef.current));
        refreshBack();
        // Chrome only starts the step once it has written the entries just put back (a
        // question's answer puts up to ten back), each taking it a moment: a long step back
        // over them gets longer to land, or its landing would count as another Back.
      }, 1000 + 400 * Math.abs(delta));
      window.history.go(delta);
    },
    [replaceEntry, refreshBack]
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
          putEntry(e, search);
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
    [flushSearch, replaceEntry, stepQuietly, putEntry]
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
      refreshBack();
    },
    [write, refreshBack]
  );

  /**
   * Show what the entry a Back or Forward landed on shows. `onTop`: the entries ahead of
   * it were put back and we're on the top one: back down to it, quietly.
   */
  const showLanded = useCallback(
    (landed: Entry | null, next: BoardView, dir: number, onTop: Entry | null = null) => {
      moves.current++;
      viewRef.current = next;
      setViewState(next);
      if (landed) {
        const y = readMap(SCROLL_KEY)[landed.id];
        if (typeof y === "number") pendingScroll.current = y;
      }
      // Going back, and the entries below this one show the same: settle on the lowest of
      // them now, quietly, so the next Back moves on straight away too.
      // On a dialog's leftover entry its own code steps off it: leave that alone.
      const list = landed && overlayEntryState() === null ? runOf(landed) : null;
      const to = dir < 0 && landed && list ? lowestShowing(list, landed.pos, next, closedAt.current) : landed?.pos;
      const here = onTop ?? landed;
      if (here && to !== undefined && to !== here.pos) stepQuietly(to - here.pos);
      refreshBack();
    },
    [stepQuietly, refreshBack]
  );

  /** What an entry shows: its address, less anyone closed by hand after it was written. */
  const landedView = useCallback(
    (landed: Entry | null) => {
      const next = readView(window.location.search);
      const seq = landed?.seq ?? 0;
      const kept = next.open.filter((s) => !((closedAt.current[s] ?? -1) > seq));
      if (kept.length === next.open.length) return next;
      replaceEntry(viewSearch({ ...next, open: kept }), { keepSeq: true });
      return { ...next, open: kept };
    },
    [replaceEntry]
  );

  /**
   * The entries of this visit ahead of the one we're on (`at`), put back as they were:
   * the question's own step took their place. Forward then still goes where it went,
   * and each keeps its scroll position. `keep`: the entry the screen was showing.
   * Returns the top one (we're on it now), or null if there were none.
   */
  const restoreAhead = useCallback(
    (at: Entry, keep: Entry | null) => {
      const list = runOf(at);
      const upTo = Math.max(at.pos, keep && keep.run === at.run ? keep.pos : 0) + 10;
      let top: Entry | null = null;
      for (let p = at.pos + 1; list && p < list.length && p <= upTo; p++) {
        const k = list[p];
        if (!k) break;
        const id = keep && keep.run === at.run && keep.pos === p ? keep.id : (k.i ?? newId());
        const e: Entry = { id, pos: p, seq: k.q, run: at.run };
        try {
          putEntry(e, k.s);
        } catch {
          break;
        }
        entryRef.current = e;
        remember(e, k.s, { cut: true });
        top = e;
      }
      return top;
    },
    [putEntry]
  );

  /**
   * The page asked a question of its own (closing someone with unsaved details, Escape in
   * their editor, a link to another page) and it was answered, with you staying here. The
   * question's entry took the place of the entries ahead: put them back and step quietly
   * back down, so Forward still goes where it went, as after the Back question. Only on one
   * of the board's own entries, with nothing else of ours on its way.
   */
  const restoreForward = useCallback(() => {
    if (window.location.pathname !== PATH || asking.current || held.current !== null) return;
    if (stepping.current !== null || jumping.current !== null || overlayEntryState() !== null) return;
    const at = readEntry();
    const list = at ? runOf(at) : null;
    if (!at || !list || list.length <= at.pos + 1) return;
    entryRef.current = at;
    const top = restoreAhead(at, null);
    if (top) stepQuietly(at.pos - top.pos);
  }, [restoreAhead, stepQuietly]);

  /**
   * After "Discard your changes?" (yes): the Back goes ahead. If it had already landed
   * (the screen was kept while asking) that's shown now; otherwise it goes now.
   */
  const finishBack = useCallback(() => {
    const h = held.current;
    held.current = null;
    asking.current = false;
    if (askedAt.current !== moves.current || window.location.pathname !== PATH) return;
    if (!h) {
      window.history.back();
      return;
    }
    const landed = readEntry();
    entryRef.current = landed;
    const next = landedView(landed);
    const top = landed ? restoreAhead(landed, h.from) : null;
    showLanded(landed, next, h.dir, top);
  }, [showLanded, landedView, restoreAhead]);

  /**
   * After "Keep editing": you stay where you are. If a Back or Forward had already
   * landed, the entries ahead go back as they were and we step quietly back to the one
   * the screen is showing: the address matches again, Back carries on from there as
   * before (closing whoever was opened after them first, then asking again), and
   * Forward still goes where it went.
   */
  const keepView = useCallback(() => {
    const h = held.current;
    held.current = null;
    asking.current = false;
    if (!h || askedAt.current !== moves.current || window.location.pathname !== PATH) return;
    const at = readEntry() ?? h.entry;
    const from = h.from && h.from.run === at.run && h.from.pos !== at.pos ? h.from : null;
    const top = restoreAhead(at, from);
    const here = top ?? at;
    if (from && (from.pos < at.pos || (top && top.pos >= from.pos))) {
      if (from.pos !== here.pos) stepQuietly(from.pos - here.pos);
      else refreshBack();
      return;
    }
    // Where the screen's entry was isn't known: one showing the screen, on top.
    const search = viewSearch(viewRef.current);
    const e: Entry = { id: newId(), pos: here.pos + 1, seq: nextSeq(), run: at.run };
    try {
      putEntry(e, search);
    } catch {
      return;
    }
    saveScroll(e.id, window.scrollY);
    entryRef.current = e;
    remember(e, search, { cut: true });
    refreshBack();
  }, [putEntry, refreshBack, restoreAhead, stepQuietly]);

  // Arriving: mark this entry, and take over scroll restoration (the board loads
  // after the browser would have restored it, so it always landed at the top).
  useEffect(() => {
    if (window.location.pathname !== PATH) return;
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
      // Not while the board is still loading: that's the top of an empty page. Nor while a
      // Back is held or our quiet step is on its way: the screen isn't showing that entry.
      const away = held.current !== null || stepping.current !== null;
      if (lastY !== null && entryRef.current && readyRef.current && pendingScroll.current === null && !away) {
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
      // Whichever entry is current by now: the browser's own handling again. Not
      // the value read on arrival: after Back, Forward or a reload that was this
      // board's own "manual", and the next page would keep it.
      window.history.scrollRestoration = "auto";
      boardTree = null;
      // Left for another page from here (a link): the entries after this one are gone.
      const at = entryRef.current;
      if (at && !leftByTraverse.current && !inTraverse() && window.location.pathname !== PATH) remember(at, null, { cut: true });
    };
  }, []);

  // Back and Forward between the board's own entries.
  useEffect(() => {
    const onPop = () => {
      let from = entryRef.current;
      // Where we were on the entry we just left (scroll restoration is ours, so it hasn't moved).
      // Not while a Back is held, or on our own quiet step: the screen isn't showing that entry
      // (after a question, it's the top one of the entries just put back, with its own place).
      if (from && readyRef.current && !held.current && stepping.current === null) saveScroll(from.id, window.scrollY);
      if (window.location.pathname !== PATH) {
        // Leaving the board: Next takes it from here.
        leftByTraverse.current = true;
        return;
      }
      window.clearTimeout(searchTimer.current);
      searchTimer.current = undefined;
      const landed = readEntry();
      entryRef.current = landed;

      const goal = stepGoal.current;
      stepGoal.current = null;
      // Landed somewhere other than where our quiet step was going: a Back or Forward pressed
      // just before it (Chrome lines one up behind a dialog's own step and lands only that one).
      // The screen shows where ours was going, so that's where this Back or Forward came from.
      const astray =
        stepping.current !== null &&
        !!landed &&
        !!goal &&
        landed.run === goal.run &&
        landed.pos !== goal.pos &&
        overlayEntryState() === null;
      if (astray) {
        window.clearTimeout(stepping.current!);
        stepping.current = null;
        setMoving(false);
        const k = runOf(landed)?.[goal.pos];
        from = { id: k?.i ?? newId(), pos: goal.pos, seq: k?.q ?? 0, run: goal.run };
      }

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
        setMoving(false);
        // Where you are stays put: you closed someone, you didn't go back anywhere.
        const s = viewSearch(viewRef.current);
        if (s !== window.location.search) replaceEntry(s);
        // Next writes down the address it last heard of when it catches up, a moment later:
        // after entries put back just before this step, the top one's. Ours again after it.
        for (const ms of [60, 200, 600]) {
          window.setTimeout(() => {
            const busy = stepping.current !== null || jumping.current !== null || held.current !== null;
            if (busy || !landed || entryRef.current?.id !== landed.id || window.location.pathname !== PATH) return;
            const now = viewSearch(viewRef.current);
            if (now !== window.location.search) replaceEntry(now, { keepSeq: true });
          }, ms);
        }
        refreshBack();
        return;
      }
      const ourJump = jumping.current !== null;
      if (ourJump) {
        window.clearTimeout(jumping.current!);
        jumping.current = null;
        setMoving(false);
      }

      // Someone closed by hand after this entry was written stays closed.
      const next = landedView(landed);
      const dir = landed && from && landed.run === from.run ? Math.sign(landed.pos - from.pos) : 0;

      // It would close someone with details typed but not saved: the screen stays as it is
      // and they're asked (two Backs in quick succession, a long press on Back, a Back that
      // came before their own step was back on top). The answer either shows this entry
      // (Discard) or puts one showing the screen back above it (Keep editing).
      const keep = viewRef.current.open.filter((s) => !next.open.includes(s) && unsavedRef.current.includes(s));
      if (keep.length && landed) {
        held.current = { entry: landed, dir: dir || -1, from: held.current ? held.current.from : from };
        skips.current = 0;
        refreshBack();
        askFirst(keep);
        return;
      }
      const wasHeld = held.current !== null;
      held.current = null;
      if (wasHeld && sameView(next, viewRef.current)) {
        // Back where the screen is: nothing to do, and an answer still on its way changes nothing.
        moves.current++;
        refreshBack();
        return;
      }

      // Nothing changes on this entry: carry on the same way, so a press of Back always does something.
      if (sameView(next, viewRef.current) && landed && dir !== 0) {
        skips.current = ourJump ? skips.current + 1 : 0;
        if (skips.current >= 20) return;
        // On a dialog's leftover entry its own code steps off it: leave that alone.
        const list = overlayEntryState() === null ? runOf(landed) : null;
        const to = list ? landingFor(list, landed.pos, dir, next, closedAt.current) : null;
        setMoving(true);
        jumping.current = window.setTimeout(() => {
          jumping.current = null;
          setMoving(false);
        }, 1500);
        // Straight there in one step (off the board's first entry: the page before it).
        if (to !== null && to !== landed.pos) window.history.go(to - landed.pos);
        else if (dir < 0) window.history.back();
        else window.history.forward();
        return;
      }
      skips.current = 0;
      showLanded(landed, next, dir);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [replaceEntry, stepQuietly, refreshBack, askFirst, landedView, showLanded]);

  // Put a remembered scroll position back once its rows are on screen.
  useLayoutEffect(() => {
    if (!ready || pendingScroll.current === null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
  });

  return { view, setView, finishBack, keepView, restoreForward };
}
