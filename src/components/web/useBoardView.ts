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
 *   entry that opened them, when that's all that entry did, the same way a
 *   dialog's X does. Someone closed by hand doesn't come back when Back passes an
 *   older entry that had them open, and an entry with nothing left to show is
 *   passed over, so a Back press always changes something.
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

/** id: this entry, for its scroll. pos: how far along the board's own entries it is.
 *  seq: when it was last written. prev: the address of the entry it was pushed over. */
type Entry = { id: string; pos: number; seq: number; prev?: string };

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

function readMap(key: string): Record<string, number> {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
function writeMap(key: string, map: Record<string, number>, keep = 80) {
  try {
    const entries = Object.entries(map);
    sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(entries.slice(-keep))));
  } catch {}
}

function saveScroll(id: string, y: number) {
  const map = readMap(SCROLL_KEY);
  delete map[id];
  map[id] = Math.round(y);
  writeMap(SCROLL_KEY, map);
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
  /** A step back off an entry we asked for, and the time limit on it. */
  const stepping = useRef<number | null>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  /** Entries passed over in a row (nothing left to show on them). */
  const skips = useRef(0);
  /** A scroll position to put back once the rows for it are on screen. */
  const pendingScroll = useRef<number | null>(null);
  /** People closed by hand, and when: older entries that had them open don't reopen them. */
  const closedAt = useRef<Record<string, number>>({});
  const readyRef = useRef(ready);
  useEffect(() => {
    readyRef.current = ready;
  });

  const replaceEntry = useCallback((search: string, { keepSeq = false } = {}) => {
    const cur = readEntry() ?? entryRef.current ?? { id: newId(), pos: 0, seq: 0 };
    const e: Entry = { ...cur, seq: keepSeq ? cur.seq : nextSeq() };
    try {
      // overlayEntryState keeps a dialog's mark if one is open on this entry.
      window.history.replaceState({ ...overlayEntryState(), [KEY]: e }, "", PATH + search);
    } catch {
      /* Safari refuses a burst of history calls: the address just lags */
    }
    entryRef.current = e;
  }, []);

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
      // Switching tab always makes a new entry, even back to the tab below, so Back retraces it.
      if (!push && cur?.prev !== undefined && cur.prev === search) {
        // Back to exactly what the entry below shows: step off this one, like a dialog's X.
        stepping.current = window.setTimeout(() => {
          // It never landed (the browser ignored it): just write the address.
          stepping.current = null;
          replaceEntry(viewSearch(viewRef.current));
        }, 1000);
        window.history.back();
        return;
      }
      if (push) {
        const prev = viewSearch(before);
        if (typing && prev !== here) replaceEntry(prev);
        if (entryRef.current) saveScroll(entryRef.current.id, window.scrollY);
        const e: Entry = { id: newId(), pos: (cur?.pos ?? entryRef.current?.pos ?? 0) + 1, seq: nextSeq(), prev };
        try {
          window.history.pushState({ [KEY]: e }, "", PATH + search);
          entryRef.current = e;
        } catch {
          replaceEntry(search);
        }
        return;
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
    [flushSearch, replaceEntry]
  );

  const setView = useCallback(
    (patch: Partial<BoardView>, how: { push?: boolean; closed?: string[] } = {}) => {
      const before = viewRef.current;
      const next = { ...before, ...patch };
      if (how.closed?.length) {
        const at = nextSeq();
        for (const slug of how.closed) closedAt.current[slug] = at;
        writeMap(CLOSED_KEY, closedAt.current, 200);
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
    let e = readEntry();
    if (e) {
      // Back, Forward or a reload onto an entry of ours: put its scroll back.
      const y = readMap(SCROLL_KEY)[e.id];
      if (typeof y === "number") pendingScroll.current = y;
    } else {
      e = { id: newId(), pos: 0, seq: nextSeq() };
      try {
        // Spread what's there: on a fresh load this runs before Next has wrapped the history
        // calls, and without its marks a later Back onto this entry reloads the whole page.
        window.history.replaceState({ ...window.history.state, ...overlayEntryState(), [KEY]: e }, "");
      } catch {}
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
    };
  }, []);

  // Back and Forward between the board's own entries.
  useEffect(() => {
    const onPop = () => {
      const from = entryRef.current;
      // Where we were on the entry we just left (scroll restoration is ours, so it hasn't moved).
      if (from && readyRef.current) saveScroll(from.id, window.scrollY);
      if (window.location.pathname !== PATH) return; // leaving the board: Next takes it from here
      window.clearTimeout(searchTimer.current);
      searchTimer.current = undefined;
      const landed = readEntry();
      entryRef.current = landed;

      if (stepping.current !== null) {
        // Our own step off an entry. The view is already on screen; the address may need to catch up.
        window.clearTimeout(stepping.current);
        stepping.current = null;
        // Where you are stays put: you closed someone, you didn't go back anywhere.
        const s = viewSearch(viewRef.current);
        if (s !== window.location.search) replaceEntry(s, { keepSeq: true });
        return;
      }

      let next = readView(window.location.search);
      // Someone closed by hand after this entry was written stays closed.
      const seq = landed?.seq ?? 0;
      const kept = next.open.filter((s) => !((closedAt.current[s] ?? -1) > seq));
      if (kept.length !== next.open.length) {
        next = { ...next, open: kept };
        replaceEntry(viewSearch(next), { keepSeq: true });
      }
      // Nothing changes on this entry: carry on the same way, so a press of Back always does something.
      if (sameView(next, viewRef.current) && landed && from && landed.pos !== from.pos && skips.current < 20) {
        skips.current++;
        if (landed.pos < from.pos) window.history.back();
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
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [replaceEntry]);

  // Put a remembered scroll position back once its rows are on screen.
  useLayoutEffect(() => {
    if (!ready || pendingScroll.current === null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
  });

  return { view, setView };
}
