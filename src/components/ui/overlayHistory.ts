"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

/*
 * Back closes what's open.
 *
 * While a dialog or phone sheet is open it has one history entry of its own, at the
 * same address (history.state.npOverlay = { n: this page load, d: how many deep }).
 * Back or swiping back lands under it: its entry is put straight back and it's asked
 * to close, exactly as if its X was pressed. So one that asks first ("Discard your
 * changes?") or can't close yet (saving) stays open, still with its entry.
 * Closing it any other way (X, Escape, a tap outside, a button, the page taking it
 * away) steps back off its entry, so the next Back leaves the page as usual.
 *
 * The page underneath never hears about any of this. One popstate listener, in the
 * capture phase and added before anyone else's, stops the steps it takes itself
 * before Next's router or a page's own listener (the job page, the application form)
 * can react to them.
 *
 * Modal and Menu do all this for themselves. Anything else laid over the page uses
 * useOverlayHistory(open, requestClose). Code that closes one and then changes the
 * address (router.push, history.replaceState) waits with afterOverlaysClosed(fn),
 * or its change would land on the entry that is about to be stepped off.
 *
 * None of these steps moves the page: the page's own entry doesn't restore its scroll
 * until a step down onto it has landed (Safari would otherwise put the page back where
 * it was when the dialog opened).
 *
 * A menu always closes on Back, so Back simply leaves its entry behind: nothing is put
 * back or stepped off again.
 */

const KEY = "npOverlay";

/** n: this page load. d: how many deep. sr: the page entry's own scroll restoration, to put back. */
type Marker = { n: string; d: number; sr?: ScrollRestoration };

/* The Navigation API (Chrome, Edge, Safari 26.2+): where Back or Forward came from. */
type NavEntry = { index: number; url: string | null };
type NavLike = {
  currentEntry: NavEntry | null;
  canGoForward: boolean;
  entries(): NavEntry[];
  addEventListener(type: "currententrychange", fn: (e: Event) => void): void;
  removeEventListener(type: "currententrychange", fn: (e: Event) => void): void;
};

/** menu: Back always closes it, so its entry is simply left behind. */
type Entry = { close: () => void; menu?: boolean };

type Machine = {
  nonce: string;
  pushed: () => number;
  register: (entry: Entry) => void;
  unregister: (entry: Entry) => void;
  after: (fn: () => void) => void;
  onTraverse: (fn: () => void) => () => void;
  dispose: () => void;
};

function readMarker(): Marker | null {
  const m = window.history.state?.[KEY];
  return m && typeof m === "object" && typeof m.n === "string" && typeof m.d === "number" ? m : null;
}

function createMachine(previous: { nonce: string; pushed: number } | null): Machine {
  const nonce = previous?.nonce ?? Math.random().toString(36).slice(2, 10);
  const nav = (window as unknown as { navigation?: NavLike }).navigation;

  /** Open overlays with an entry, bottom first. */
  const open: Entry[] = [];
  /** How many of our entries sit above the page's own entry right now. */
  let pushed = previous?.pushed ?? 0;
  /** The address of the page's own entry, under ours. */
  let baseHref = window.location.href;
  /** The page entry's own scroll restoration, while ours are "manual". */
  let pageRestoration: ScrollRestoration = "auto";
  /** The page's setting, waiting to go back on its entry just after a step down onto it. */
  let restoreLater: ScrollRestoration | null = null;
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  /** Steps we took ourselves and are waiting for. swallow: keep it from the page.
   *  sr: put this scroll restoration back on the entry it lands on (the page's own).
   *  href: the address to keep there (the page may have changed it while a dialog was open). */
  type Step = { swallow: boolean; dir: number; sr?: ScrollRestoration; href?: string };
  const expected: Step[] = [];
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  let flushQueued = false;
  const waiting: (() => void)[] = [];
  const traverseListeners = new Set<() => void>();
  /** The entry the last Back or Forward came from (Navigation API only). */
  let lastFrom: NavEntry | null = null;
  /** Where the page was after the last step we saw: a fallback without the Navigation API. */
  let restHref: string | null = window.location.href;

  const mine = (m: Marker | null): m is Marker => !!m && m.n === nonce;

  function push(d: number, url?: string) {
    try {
      // Spreading the state keeps Next's __NA and tree (so Next leaves it alone) and
      // any page's own marks (the form's step, the client page's person).
      window.history.pushState({ ...window.history.state, [KEY]: { n: nonce, d, sr: pageRestoration } }, "", url);
      // The page mustn't move under a dialog while we step on and off its entries
      // (Safari otherwise jumps it to the top when an entry is put back).
      window.history.scrollRestoration = "manual";
    } catch {
      /* Safari refuses a burst of history calls. Back then just leaves, as before. */
    }
  }

  /** Before the first entry: the page's own entry stops restoring scroll for now. */
  function holdPageScroll() {
    // Still waiting to be put back from the last time: that's the page's own setting.
    pageRestoration = restoreLater ?? window.history.scrollRestoration;
    restoreLater = null;
    clearTimeout(restoreTimer);
    window.history.scrollRestoration = "manual";
  }

  /** The page's own scroll restoration, put back on its entry once a step down onto it has landed. */
  function putBackPageScroll(sr: ScrollRestoration) {
    // Not straight away: set while Back or a step lands, Safari still restores the
    // scroll the page had when the menu or dialog opened (a menu closed by scrolling
    // would jump the page back). A moment later it only applies to the next visit.
    restoreLater = sr;
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      const put = restoreLater;
      restoreLater = null;
      // On an entry that isn't ours: the page's own (or one it went on to, which took "manual" from it).
      if (put && !readMarker()) window.history.scrollRestoration = put;
    }, 0);
  }

  function go(delta: number, swallow: boolean, sr?: ScrollRestoration, href?: string) {
    if (!delta) return;
    expected.push({ swallow, dir: Math.sign(delta), sr, href });
    clearTimeout(giveUpTimer);
    // A step that never arrives (the browser ignored it) mustn't hold everything up.
    giveUpTimer = setTimeout(() => {
      expected.length = 0;
      const m = readMarker();
      pushed = mine(m) ? Math.min(m.d, open.length) : 0;
      flush();
    }, 2000);
    window.history.go(delta);
  }

  function scheduleFlush() {
    if (flushQueued) return;
    flushQueued = true;
    // After this commit: a dialog that closes and another that opens in the same
    // commit (or React's StrictMode mounting twice) settle into one change.
    queueMicrotask(flush);
  }

  /** Make the history match what's open. */
  function flush() {
    flushQueued = false;
    if (expected.length) return; // again once our step has landed
    const want = open.length;
    if (want !== pushed) {
      const m = readMarker();
      const onOurs = pushed > 0 && mine(m) && m.d === pushed;
      if (want > pushed) {
        // Our entries were replaced or left behind (another page): start again from here.
        if (!onOurs) pushed = 0;
        if (pushed === 0) {
          baseHref = window.location.href;
          holdPageScroll();
        }
        for (let d = pushed + 1; d <= want; d++) push(d);
        pushed = want;
        restHref = window.location.href;
      } else {
        // Step back off the entries of what closed, all in one go. Only from our own
        // entry: if the page has moved on (it navigated, or replaced the entry) the
        // step would undo that instead.
        if (onOurs) go(want - pushed, true, want === 0 ? pageRestoration : undefined, window.location.href);
        else {
          restHref = null;
          // The page moved on to an entry of its own, which took our "manual" from ours.
          if (want === 0) window.history.scrollRestoration = pageRestoration;
        }
        pushed = want;
      }
    }
    settle();
  }

  function settle() {
    if (flushQueued || expected.length || !waiting.length) return;
    for (const fn of waiting.splice(0)) {
      try {
        fn();
      } catch (err) {
        console.error(err);
      }
    }
  }

  /** On a dialog's entry with no dialog open (Forward after closing one, a reload with one open): step off it. */
  function stepOffStale(e: PopStateEvent | null, from: NavEntry | null, dir: number) {
    const m = readMarker();
    if (!m) return;
    const here = window.location.href;
    // The page only needs to hear about it if it was somewhere else a moment ago.
    if (e && (from ? from.url : restHref) === here) e.stopImmediatePropagation();
    restHref = here;
    const current = nav?.currentEntry;
    if (dir > 0 && nav?.canGoForward && current) {
      // Going Forward: carry on to wherever was next, so Forward is never stuck here.
      const next = nav.entries()[current.index + 1];
      go(1, !!next && next.url === here);
    } else {
      // Down to the page's own entry, at this same address.
      go(-Math.max(1, m.d), true, m.sr ?? "auto");
    }
  }

  function onEntryChange(e: Event) {
    const ev = e as Event & { from?: NavEntry | null; navigationType?: string | null };
    lastFrom = ev.navigationType === "traverse" ? (ev.from ?? null) : null;
  }

  function onPopState(e: PopStateEvent) {
    const from = lastFrom;
    lastFrom = null;

    // One of our own steps.
    const step = expected.shift();
    if (step) {
      if (step.swallow) e.stopImmediatePropagation();
      if (step.sr) putBackPageScroll(step.sr);
      if (step.href && step.href !== window.location.href) {
        // The page changed its address while the dialog was open (the job page moving to
        // the next person): keep that address. With Next's own state, so Next leaves it be.
        try {
          window.history.replaceState({ ...window.history.state }, "", step.href);
        } catch {
          /* the page just shows the address it had when the dialog opened */
        }
      }
      if (expected.length) return;
      clearTimeout(giveUpTimer);
      restHref = window.location.href;
      if (!open.length && readMarker()) stepOffStale(null, null, step.dir);
      else flush();
      return;
    }

    // Back or Forward (or a page stepping through its own entries).
    const hadMenu = traverseListeners.size > 0;
    for (const fn of [...traverseListeners]) fn();
    const m = readMarker();
    const here = window.location.href;

    if (open.length) {
      if (here !== baseHref) {
        // Somewhere else entirely (a long press on Back): let the page follow it. Menus
        // just close; anything else still open gets a new entry here.
        for (let i = open.length - 1; i >= 0; i--) {
          const entry = open[i];
          if (!entry.menu) continue;
          open.splice(i, 1);
          entry.close();
        }
        pushed = 0;
        restHref = here;
        scheduleFlush();
        return;
      }
      const d = mine(m) ? m.d : 0;
      if (d === pushed) {
        // Its own entry: something on the page itself changed. That's the page's business.
        restHref = here;
        return;
      }
      e.stopImmediatePropagation();
      if (d > pushed) {
        // Forward onto an entry of one closed earlier: back down to the open one's, quietly.
        go(pushed - d, true);
        return;
      }
      const top = open[open.length - 1];
      if (top.menu && d === pushed - 1 && open.length === pushed) {
        // Back (or swiping back) from a menu's own entry: the menu closes, and its entry is
        // simply gone. Nothing to put back or step off, and whatever it's on stays as it was.
        open.pop();
        pushed = d;
        restHref = here;
        // The page moved on while it was open (the job page's next person): keep that address.
        if (from?.url && from.url !== here) {
          try {
            window.history.replaceState({ ...window.history.state }, "", from.url);
            restHref = window.location.href;
          } catch {
            /* the page just shows the address it had when the menu opened */
          }
        }
        if (d === 0) putBackPageScroll(pageRestoration);
        top.close();
        settle();
        return;
      }
      // Back (or swiping back) from it: put its entry straight back, then ask it to close as
      // if its X was pressed. If it stays open (it asks first, or it's busy) it keeps its entry.
      // A menu open in it is the only thing this Back closes.
      const url = from?.url ?? undefined;
      if (d === 0) window.history.scrollRestoration = "manual";
      for (let i = d + 1; i <= pushed; i++) push(i, url);
      restHref = here;
      if (!hadMenu) open[open.length - 1].close();
      return;
    }

    if (m) {
      const current = nav?.currentEntry;
      stepOffStale(e, from, from && current ? Math.sign(current.index - from.index) || -1 : -1);
      return;
    }
    restHref = here;
  }

  window.addEventListener("popstate", onPopState, true);
  nav?.addEventListener("currententrychange", onEntryChange);

  // A reload while a dialog was open lands on its entry, with nothing open.
  if (!previous && readMarker()) stepOffStale(null, null, -1);

  return {
    nonce,
    pushed: () => pushed,
    register(entry) {
      open.push(entry);
      scheduleFlush();
    },
    unregister(entry) {
      const i = open.indexOf(entry);
      if (i === -1) return;
      open.splice(i, 1);
      scheduleFlush();
    },
    after(fn) {
      waiting.push(fn);
      settle();
    },
    onTraverse(fn) {
      traverseListeners.add(fn);
      return () => {
        traverseListeners.delete(fn);
      };
    },
    dispose() {
      window.removeEventListener("popstate", onPopState, true);
      nav?.removeEventListener("currententrychange", onEntryChange);
      clearTimeout(giveUpTimer);
      clearTimeout(restoreTimer);
      if (restoreLater && !readMarker()) window.history.scrollRestoration = restoreLater;
      for (const fn of waiting.splice(0)) fn();
    },
  };
}

/* One per page load. In development a hot reload of this file hands over to the new code. */
type Holder = { __npOverlayHistory?: Machine };
let machine: Machine | null = null;
if (typeof window !== "undefined") {
  const holder = window as unknown as Holder;
  const previous = holder.__npOverlayHistory;
  previous?.dispose();
  machine = createMachine(previous ? { nonce: previous.nonce, pushed: previous.pushed() } : null);
  holder.__npOverlayHistory = machine;
}

/**
 * Gives something laid over the page (a dialog, a sheet, a full-screen viewer) a history
 * entry while `open`, so Back or swiping back calls `requestClose` instead of leaving the
 * page. Closing it any other way steps back off the entry by itself. Modal and Menu already
 * do this; use it for overlays that aren't built on them.
 *
 *   useOverlayHistory(open, () => setOpen(false));
 *
 * `requestClose` can decline (ask first, or ignore it while saving): the overlay then
 * keeps its entry. `enabled: false` for an overlay whose page manages its own entry.
 * `menu: true` for one that always closes on Back (Menu): Back then just leaves its
 * entry behind, instead of putting it back and stepping off it again.
 *
 * Returns `release()`, for a page that writes an entry of its own over the overlay's
 * (replaceState on it) and then goes on through history straight away. The overlay is
 * let go of there and then, instead of when React next updates the page: a step the
 * page takes can land first (Safari lands one at once), and an overlay still open
 * then would put a new entry of its own on top, which cuts off everything ahead for
 * Forward. Nothing steps back off the entry: it's the page's now. The overlay comes
 * back, with a new entry, the next time `open` turns true.
 */
export function useOverlayHistory(
  open: boolean,
  requestClose: () => void,
  { enabled = true, menu = false }: { enabled?: boolean; menu?: boolean } = {},
) {
  const latest = useRef(requestClose);
  useEffect(() => {
    latest.current = requestClose;
  });
  /** The entry registered now, for release(). */
  const current = useRef<{ m: Machine; entry: Entry } | null>(null);
  // A layout effect, so the step back is already asked for when afterOverlaysClosed looks.
  useLayoutEffect(() => {
    const m = machine;
    if (!open || !enabled || !m) return;
    const entry: Entry = { close: () => latest.current(), menu };
    m.register(entry);
    current.current = { m, entry };
    return () => {
      if (current.current?.entry === entry) current.current = null;
      m.unregister(entry);
    };
  }, [open, enabled, menu]);
  return useCallback(() => {
    const c = current.current;
    current.current = null;
    // Its entry no longer carries a mark of ours, so the machine just forgets it (in a
    // moment, once the page's calls are done) and steps nowhere.
    c?.m.unregister(c.entry);
  }, []);
}

/**
 * Runs `fn` once the history entries of overlays that just closed are gone. Use it for
 * anything that changes the address straight after closing one:
 *
 *   setOpen(false);
 *   afterOverlaysClosed(() => router.push(`/admin/${job.id}`));
 *
 * useConfirm() already waits like this before it answers.
 */
export function afterOverlaysClosed(fn: () => void) {
  const m = machine;
  if (!m) {
    fn();
    return;
  }
  // First let React finish the commit that closes it: that's when its step back is asked for.
  setTimeout(() => setTimeout(() => m.after(fn), 0), 0);
}

/** afterOverlaysClosed as a promise: `await overlaysClosed()`. */
export function overlaysClosed() {
  return new Promise<void>((resolve) => afterOverlaysClosed(resolve));
}

/**
 * Calls `fn` on every Back or Forward (not the overlays' own steps). Menus close on it.
 * Returns the unsubscribe.
 */
export function onHistoryTraverse(fn: () => void) {
  return machine ? machine.onTraverse(fn) : () => {};
}

/**
 * The state to pass when a page replaces its address while a dialog may be open, so the
 * dialog's entry keeps its mark (with null, closing it couldn't step back off it):
 *
 *   window.history.replaceState(overlayEntryState(), "", url);
 *
 * Only for replaceState. A new entry (pushState) is the page's own, not the dialog's.
 */
export function overlayEntryState(): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;
  const m = readMarker();
  return m ? { [KEY]: m } : null;
}
