"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, Suspense } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { StatePage } from "@/components/ui/StatePage";
import { ErrorState } from "@/components/ui/ErrorState";
import { usePageTitle } from "@/components/ui/usePageTitle";
import { useToast } from "@/components/ui/UIProvider";
import { useToastOffset } from "@/components/ui/useToastOffset";
import { afterOverlaysClosed } from "@/components/ui/overlayHistory";
import { useShortlistWrites, type WriteResult } from "@/components/client/useShortlistWrites";
import { useNoteDrafts } from "@/components/client/useNoteDrafts";
import { type ShortlistPerson, type ShareData } from "@/components/client/types";
import { PersonCard } from "@/components/client/PersonCard";
import { ChevronRightIcon, HeartIcon } from "@/components/client/icons";
import { PicksSheet } from "@/components/client/PicksSheet";
import { PersonView } from "@/components/client/PersonView";
import type { Notice } from "@/components/client/InlineNotice";
import {
  ShortlistHeader,
  ShortlistSkeleton,
  DeadLinkPage,
  type DeadReason,
} from "@/components/client/ShortlistStates";
import { DEAD_LINK_TITLE, shortlistTitle } from "./titles";

type PublicSubmission = ShortlistPerson;

/** Where a heart was tapped: decides whether Undo and errors need a toast. */
type PickSource = "grid" | "person" | "sheet";

/** Marks a history entry for a person opened from the grid (see openPerson). */
const PERSON_ENTRY = "npPersonFromGrid";
/** Marks the history entry the open picks sheet adds (see openPicks). */
const PICKS_ENTRY = "npPicksSheet";

type RoleGroup = { key: string; role: string | null; people: PublicSubmission[] };

/** The grid shows everyone, or only the client's picks. */
type GridView = "all" | "picks";

/** Where the grid was scrolled to, per view, for this tab (sessionStorage survives a reload). */
const scrollKey = (token: string) => `np-shortlist-scroll:${token}`;
function readGridScroll(token: string): Partial<Record<GridView, number>> {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(scrollKey(token)) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}
function storeGridScroll(token: string, scroll: Partial<Record<GridView, number>>) {
  try {
    window.sessionStorage.setItem(scrollKey(token), JSON.stringify(scroll));
  } catch {
    /* private mode or full: a reload just starts at the top */
  }
}

// Roles from an earlier job keep the order the agency used for it.
const ROLE_ORDER = ["Hero", "Mum", "Brother"];

/**
 * People grouped by role, in the order the grid shows them. People without a
 * role come last. The grid, the "2 of 8" counter, the arrows and the arrow
 * keys all follow this one order.
 */
function groupByRole(people: PublicSubmission[]): RoleGroup[] {
  const byRole = new Map<string, PublicSubmission[]>();
  for (const p of people) {
    const key = p.role || "";
    if (!byRole.has(key)) byRole.set(key, []);
    byRole.get(key)!.push(p);
  }
  const keys = [...byRole.keys()].sort((a, b) => {
    if (!a) return 1;
    if (!b) return -1;
    const ai = ROLE_ORDER.indexOf(a);
    const bi = ROLE_ORDER.indexOf(b);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.localeCompare(b);
  });
  return keys.map((key) => ({ key: key || "_none", role: key || null, people: byRole.get(key)! }));
}

type LoadResult =
  | { kind: "ready"; data: ShareData }
  | { kind: "dead"; reason: DeadReason }
  | { kind: "error" };

/**
 * Only a 404 not_found or a 403 expired/revoked means the link is gone.
 * A server error, an HTML error page or no signal is "error", so the client
 * gets Try again instead of being told their link is dead.
 */
async function loadShortlist(token: string): Promise<LoadResult> {
  try {
    const res = await fetch(`/api/shortlist/${token}`, { cache: "no-store" });
    if (res.ok) return { kind: "ready", data: (await res.json()) as ShareData };
    const code = await res
      .json()
      .then((b: { error?: string }) => b?.error)
      .catch(() => undefined);
    if (res.status === 404 && code === "not_found") return { kind: "dead", reason: "not_found" };
    if (res.status === 403 && (code === "expired" || code === "revoked")) return { kind: "dead", reason: code };
    return { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export default function ClientShortlistPage() {
  // useSearchParams (the open person is ?p=<id>) needs a Suspense boundary.
  return (
    <Suspense fallback={<ShortlistSkeleton />}>
      <ClientLookbook />
    </Suspense>
  );
}

function ClientLookbook() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<ShareData | null>(null);
  // "dead" only when the API says the link itself is gone. Anything else
  // (server error, bad signal) is "error" and offers Try again.
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [dead, setDead] = useState<DeadReason | null>(null);
  // Set when a save fails because the link died while the page was open.
  const [deadNote, setDeadNote] = useState<string | undefined>();
  // The open person lives in the URL (?p=<id>), so browser Back and the
  // phone's swipe-back close it instead of leaving the shortlist.
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const activeParam = searchParams.get("p");


  const toast = useToast();
  // Set once a save says the agency switched picks off: view only from then on.
  const selectionsOffShown = useRef(false);
  // The floating "Review picks" button: toasts sit above it while it shows.
  const [picksButton, setPicksButton] = useState<HTMLButtonElement | null>(null);
  useToastOffset(picksButton);

  // "Your picks" filter on the grid, and the picks review sheet.
  const [onlyPicks, setOnlyPicks] = useState(false);
  const [picksOpen, setPicksOpen] = useState(false);
  // Who the sheet lists: the picks when it opened (un-hearting in it keeps the row).
  const [sheetIds, setSheetIds] = useState<string[]>([]);
  // Picks that didn't save, shown next to the person's heart or Select
  // button wherever it shows: what the client asked for.
  const [pickErrors, setPickErrors] = useState<Record<string, boolean>>({});
  const clearPickError = useCallback((id: string) => {
    setPickErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const { write, flushNow } = useShortlistWrites(token);

  // What's on screen right now, for save results that arrive later: a
  // message only needs a toast if the place it belongs isn't showing.
  const onScreen = useRef<{ data: ShareData | null; activeId: string | null; sheetIds: string[] | null }>({
    data: null,
    activeId: null,
    sheetIds: null,
  });

  // Toasts about notes that couldn't be saved, one per person.
  const noteToasts = useRef(new Map<string, number>());
  // Toasts about picks (Undo, couldn't save): they go when picks are switched off.
  const pickToasts = useRef(new Set<number>());
  // Each person's "removed from your picks" toast (one at a time): any new
  // tap on their heart closes it, and un-hearting again shows a fresh one.
  const undoToasts = useRef(new Map<string, number>());
  // People whose last pick failed: that message's Try again sends their note too.
  const pickFailed = useRef(new Set<string>());

  // The open picks sheet has a history entry of its own (see openPicks), so
  // Back closes it. Closing it any other way steps back off that entry, so
  // the next Back leaves the page as usual. These run once that step is done.
  const afterPicksEntry = useRef<(() => void)[] | null>(null);
  const leavePicksEntry = useCallback((then?: () => void) => {
    if (!afterPicksEntry.current) {
      if (!window.history.state?.[PICKS_ENTRY]) return then?.();
      afterPicksEntry.current = [];
      window.history.back();
    }
    if (then) afterPicksEntry.current.push(then);
  }, []);
  /** Runs `fn` now, or once a step back off the sheet's entry (just closed) is done. */
  const afterPicksStep = useCallback((fn: () => void) => {
    if (afterPicksEntry.current) afterPicksEntry.current.push(fn);
    else fn();
  }, []);

  /** A save came back saying the link is gone or picks are off: show that. */
  const handleWriteResult = useCallback((result: WriteResult) => {
    if (result.ok) return;
    if (result.dead) {
      setDeadNote("Your last change wasn't saved.");
      setDead(result.dead);
      setPicksOpen(false);
      leavePicksEntry();
    } else if (result.selectionsOff) {
      if (!selectionsOffShown.current) {
        selectionsOffShown.current = true;
        toast("Picks have been switched off for this link.");
      }
      // View only from now on: show everyone again (the filter goes with the
      // hearts), close the picks sheet and drop any pick or note messages
      // (their Undo or Try again can't work any more).
      setData((prev) => (prev ? { ...prev, allow_selections: false } : prev));
      setOnlyPicks(false);
      setPicksOpen(false);
      leavePicksEntry();
      setPickErrors({});
      pickFailed.current.clear();
      for (const shown of [...noteToasts.current.values(), ...pickToasts.current]) toast.dismiss(shown);
      noteToasts.current.clear();
      pickToasts.current.clear();
      undoToasts.current.clear();
    }
  }, [toast, leavePicksEntry]);

  const firstNameOf = (id: string) =>
    onScreen.current.data?.submissions.find((s) => s.id === id)?.first_name ?? "this person";
  /** Is this person's note field showing (person view, or the picks sheet when it's open)? */
  const noteOnScreen = (id: string) => {
    const { data: d, activeId: a, sheetIds: sheet } = onScreen.current;
    const person = d?.submissions.find((s) => s.id === id);
    if (!d?.allow_selections || !person?.selected) return false;
    return sheet ? sheet.includes(id) : a === id;
  };
  /** Is this person's heart or Select button showing (person view, or the open picks sheet)? */
  const pickOnScreen = (id: string) => {
    const { data: d, activeId: a, sheetIds: sheet } = onScreen.current;
    if (!d?.allow_selections) return false;
    return sheet ? sheet.includes(id) : a === id;
  };

  const retryNote = useRef<(id: string) => void>(() => {});
  const dismissNoteToast = useCallback((id: string) => {
    const shown = noteToasts.current.get(id);
    if (shown !== undefined) toast.dismiss(shown);
    noteToasts.current.delete(id);
  }, [toast]);

  /**
   * A note's save came back. If it failed and the client has moved on (next
   * person, back to the grid, sheet closed), the error under the field can't
   * be seen any more, so say it in a toast with Try again. The note is kept
   * and sent again anyway when they leave the page or the signal comes back.
   */
  const handleNoteResult = useCallback((result: WriteResult, id: string) => {
    if (result.ok) {
      dismissNoteToast(id);
      return;
    }
    if (result.dead || result.selectionsOff) {
      handleWriteResult(result);
      return;
    }
    // Picks were switched off meanwhile: that message says it all.
    if (selectionsOffShown.current) return;
    if (pickFailed.current.has(id) || noteOnScreen(id)) return;
    dismissNoteToast(id);
    const name = firstNameOf(id);
    noteToasts.current.set(
      id,
      result.gone
        ? toast(`Couldn't save. ${name} is no longer on this shortlist.`, { tone: "error" })
        : toast(`Couldn't save your note about ${name}.`, {
            tone: "error",
            action: { label: "Try again", onClick: () => retryNote.current(id) },
          }),
    );
  }, [handleWriteResult, dismissNoteToast, toast]);

  const notes = useNoteDrafts({ write, flushNow, onResult: handleNoteResult });
  useEffect(() => {
    retryNote.current = notes.retry;
  });

  // Bumped by "Try again" to load the shortlist again.
  const [loadKey, setLoadKey] = useState(0);

  // What the server last confirmed for each heart, to fall back to if a save fails.
  const savedPicks = useRef(new Map<string, boolean>());
  // Counts taps per person, so only the latest tap's result can undo the heart.
  const pickTaps = useRef(new Map<string, number>());
  // The heart that should do its little bounce.
  const [bounceId, setBounceId] = useState<string | null>(null);

  const resetNotes = notes.reset;
  useEffect(() => {
    let cancelled = false;
    loadShortlist(token).then((result) => {
      if (cancelled) return;
      if (result.kind === "ready") {
        resetNotes(result.data.submissions);
        savedPicks.current = new Map(result.data.submissions.map((p) => [p.id, p.selected]));
        setData(result.data);
        setStatus("ready");
      } else if (result.kind === "dead") {
        setDead(result.reason);
      } else {
        setStatus("error");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, loadKey, resetNotes]);

  const retry = useCallback(() => {
    setStatus("loading");
    setLoadKey((k) => k + 1);
  }, []);

  // The grid's cards fade in one after another when it first shows, and only
  // then: coming back from a person, the faces are simply there.
  const [introDone, setIntroDone] = useState(false);
  useEffect(() => {
    if (status !== "ready" || introDone) return;
    const timer = setTimeout(() => setIntroDone(true), 1100);
    return () => clearTimeout(timer);
  }, [status, introDone]);

  const groups = useMemo(() => (data ? groupByRole(data.submissions) : []), [data]);
  const everyone = useMemo(() => groups.flatMap((g) => g.people), [groups]);
  // Who next/previous steps through: the grid as shown. With "Your picks" on,
  // the open person stays in the list even if just un-hearted.
  const ordered = useMemo(
    () => (onlyPicks ? everyone.filter((s) => s.selected || s.id === activeParam) : everyone),
    [everyone, onlyPicks, activeParam],
  );
  const activeIndex = activeParam ? ordered.findIndex((s) => s.id === activeParam) : -1;
  const active = activeIndex >= 0 ? ordered[activeIndex] : null;
  const activeId = active?.id ?? null;

  useEffect(() => {
    onScreen.current = { data, activeId, sheetIds: picksOpen ? sheetIds : null };
  });

  // Tab title: the casting, the open person, or what's wrong with the link.
  // The casting and dead-link titles are the ones the server sends first
  // (./titles), so the tab doesn't change when the shortlist loads.
  usePageTitle(
    dead
      ? DEAD_LINK_TITLE[dead]
      : active && data
        ? `${active.first_name} ${active.last_name} · ${data.job.title}`.trim()
        : data
          ? shortlistTitle(data.job.title)
          : null,
  );

  // The page puts the grid's scroll back itself (after a person, after a
  // reload), so the browser's own restoring can't undo that a moment later.
  useEffect(() => {
    const before = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = before;
    };
  }, []);

  // Where the grid was scrolled to (everyone, or only picks), to come back to
  // after a person. Kept for the tab too, so a reload (or a phone reloading a
  // tab in the background) comes back to the same place.
  const gridView: GridView = onlyPicks ? "picks" : "all";
  const gridViewRef = useRef(gridView);
  useLayoutEffect(() => {
    gridViewRef.current = gridView;
  });
  const gridScroll = useRef<Partial<Record<GridView, number>> | null>(null);
  const savedGridScroll = useCallback((view: GridView) => {
    gridScroll.current ??= readGridScroll(token);
    return gridScroll.current[view] ?? 0;
  }, [token]);
  const saveGridScroll = useCallback((y: number) => {
    gridScroll.current = { ...(gridScroll.current ?? readGridScroll(token)), [gridViewRef.current]: Math.round(y) };
    storeGridScroll(token, gridScroll.current);
  }, [token]);
  useEffect(() => {
    if (activeId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Only while the grid is what's in the URL: the swap to a person can
    // clamp the scroll a moment before this listener goes.
    const onScroll = () => {
      if (timer || new URLSearchParams(window.location.search).get("p")) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!new URLSearchParams(window.location.search).get("p")) saveGridScroll(window.scrollY);
      }, 150);
    };
    // Leaving or reloading straight after a scroll still keeps it.
    const onPageHide = () => {
      if (!new URLSearchParams(window.location.search).get("p")) saveGridScroll(window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [activeId, saveGridScroll]);

  // After a reload on the grid, back to where it was (once it has loaded).
  const loadScrollDone = useRef(false);
  useLayoutEffect(() => {
    if (status !== "ready" || loadScrollDone.current) return;
    loadScrollDone.current = true;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (!activeId && (nav?.type === "reload" || nav?.type === "back_forward")) {
      window.scrollTo(0, savedGridScroll(gridView));
    }
  }, [status, activeId, gridView, savedGridScroll]);

  // A person opened from the grid gets its own history entry, marked so that
  // closing it (from wherever: a click, Back then Forward, a reload) steps
  // back to the grid entry before it. A shared ?p= link has no grid entry
  // behind it, so closing that one swaps the person for the grid in place.
  // A tap straight after closing the picks sheet waits for its step back, or
  // that step would land on the new entry and undo the tap.
  const openPerson = useCallback((id: string) => afterPicksStep(() => {
    setIntroDone(true);
    saveGridScroll(window.scrollY);
    window.history.pushState({ [PERSON_ENTRY]: true }, "", `${pathname}?p=${encodeURIComponent(id)}`);
  }), [pathname, afterPicksStep, saveGridScroll]);

  /**
   * Previous / next person: replaces the entry, so one Back returns to the grid.
   * Like Back and Review picks below, it waits for a full-screen photo that just
   * closed to step back off its history entry, or that step would undo it.
   */
  const showPerson = useCallback((id: string) => afterOverlaysClosed(() => {
    const fromGrid = Boolean(window.history.state?.[PERSON_ENTRY]);
    window.history.replaceState({ [PERSON_ENTRY]: fromGrid }, "", `${pathname}?p=${encodeURIComponent(id)}`);
  }), [pathname]);

  const closePerson = useCallback(() => afterOverlaysClosed(() => {
    if (window.history.state?.[PERSON_ENTRY]) window.history.back();
    else window.history.replaceState(null, "", pathname);
  }), [pathname]);

  // A person opens at the top; closing goes back to where the grid was, with
  // keyboard focus on the card of the person you were last on. If you moved
  // on to people further down (or up), the grid comes back with that card in
  // the middle of the screen instead, so you carry on from there.
  const lastOpenId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (activeId) {
      window.scrollTo(0, 0);
      lastOpenId.current = activeId;
    } else if (lastOpenId.current) {
      const id = lastOpenId.current;
      lastOpenId.current = null;
      window.scrollTo(0, savedGridScroll(gridView));
      const card = document.querySelector<HTMLElement>(`[data-open-id="${CSS.escape(id)}"]`);
      if (!card) return;
      const rect = card.getBoundingClientRect();
      // Clear of the sticky header and of the Review picks button along the bottom.
      // Mostly in view already (it's the one you opened from here): leave the grid be.
      const top = 64;
      const bottom = window.innerHeight - 88;
      const inView = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
      if (inView < rect.height / 2) {
        const room = bottom - top;
        const offset = rect.height > room ? rect.top - top : rect.top + rect.height / 2 - (top + room / 2);
        window.scrollTo(0, Math.max(0, window.scrollY + offset));
      }
      card.focus({ preventScroll: true });
    }
  }, [activeId, gridView, savedGridScroll]);

  // Where keyboard focus goes once the grid has changed under it (see
  // setPick): a person's heart, or the "Your picks" filter button.
  const focusAfter = useRef<{ heart: string } | "picksFilter" | null>(null);
  const picksFilterButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const el =
      target === "picksFilter"
        ? picksFilterButton.current
        : document.querySelector<HTMLElement>(`[data-pick-id="${CSS.escape(target.heart)}"]`);
    el?.focus();
  });

  // "Show only my picks" in the sheet: the grid is shorter now, so show it
  // from the top with the Everyone / Your picks filter in view.
  const [picksFilterShown, setPicksFilterShown] = useState(0);
  useLayoutEffect(() => {
    if (picksFilterShown) window.scrollTo(0, 0);
  }, [picksFilterShown]);

  // A ?p= for someone who isn't on this shortlist: just show the grid.
  useEffect(() => {
    if (data && activeParam && !everyone.some((s) => s.id === activeParam)) {
      window.history.replaceState(null, "", pathname);
    }
  }, [data, activeParam, everyone, pathname]);

  const commitAllNotes = notes.commitAll;
  const showPicks = useCallback(() => {
    setSheetIds(everyone.filter((s) => s.selected).map((s) => s.id));
    setPicksOpen(true);
  }, [everyone]);
  /** The picks sheet gets its own history entry, so Back or swiping back closes it first. */
  const openPicks = useCallback(() => afterPicksStep(() => afterOverlaysClosed(() => {
    showPicks();
    if (!window.history.state?.[PICKS_ENTRY]) {
      window.history.pushState({ [PERSON_ENTRY]: Boolean(window.history.state?.[PERSON_ENTRY]), [PICKS_ENTRY]: true }, "");
    }
  })), [showPicks, afterPicksStep]);
  /** X, Escape, a tap outside, Done...: `then` runs once its history entry is gone too. */
  const closePicks = useCallback((then?: () => void) => {
    // Closing removes the note fields without a blur: save what was typed.
    commitAllNotes();
    setPicksOpen(false);
    leavePicksEntry(then);
  }, [commitAllNotes, leavePicksEntry]);

  // Back, Forward or a reload onto the sheet's entry opens it, and off it
  // closes it (saving notes typed in it). If picks are off it can't open:
  // step back off its entry instead.
  const syncPicks = useRef(() => {});
  useEffect(() => {
    syncPicks.current = () => {
      if (!data) return;
      const wanted = Boolean(window.history.state?.[PICKS_ENTRY]);
      if (wanted && !data.allow_selections) {
        leavePicksEntry();
      } else if (wanted && !picksOpen) {
        showPicks();
      } else if (!wanted && picksOpen) {
        commitAllNotes();
        setPicksOpen(false);
      }
    };
  });
  useEffect(() => {
    const onPopState = () => {
      const after = afterPicksEntry.current;
      afterPicksEntry.current = null;
      syncPicks.current();
      // Not until the browser has put back the page's scroll for this entry,
      // or it would undo going to the top. It does that at the page's next
      // layout, so wait for the frame after next.
      if (after?.length) {
        requestAnimationFrame(() => requestAnimationFrame(() => after.forEach((then) => then())));
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (status === "ready") syncPicks.current();
  }, [status]);

  // Save the note of the person being left (next, previous, back, Escape).
  // Leaving removes the field without a blur, so this is what saves it.
  const commitNote = notes.commit;
  useEffect(() => {
    if (!activeId) return;
    return () => commitNote(activeId);
  }, [activeId, commitNote]);

  // Get the faces either side ready before they're needed: straight away the
  // first photo of the person before and the next two (decoded, so they swap
  // in at once), then the rest of the next person's photos once the page is
  // idle (skipped if you've already moved on).
  useEffect(() => {
    if (activeIndex === -1) return;
    const load = (url: string) => {
      const img = new window.Image();
      img.decoding = "async";
      img.src = url;
      img.decode().catch(() => {});
    };
    for (const i of [activeIndex + 1, activeIndex - 1, activeIndex + 2]) {
      const first = ordered[i]?.photos[0];
      if (first) load(first);
    }
    const rest = ordered[activeIndex + 1]?.photos.slice(1) ?? [];
    if (rest.length === 0) return;
    const later = () => rest.forEach(load);
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(later, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(later, 300);
    return () => clearTimeout(timer);
  }, [activeIndex, ordered]);

  // Undo and Try again run later, from a toast: always use the latest setPick.
  const setPickRef = useRef<(id: string, selected: boolean, from: PickSource, focusHeart?: boolean) => void>(
    () => {},
  );

  const applyPick = useCallback((id: string, selected: boolean) => {
    setData((prev) => prev ? {
      ...prev,
      submissions: prev.submissions.map((s) => (s.id === id ? { ...s, selected } : s)),
    } : prev);
  }, []);

  /**
   * Heart or un-heart someone. The heart changes straight away; if the save
   * fails it goes back to what the server has and a message offers Try again:
   * next to the button that was tapped if it's still showing, else a toast.
   * Un-hearting from the grid offers Undo (the note is kept either way). In
   * the person view and the picks sheet the button stays put and is the undo.
   * focusHeart puts keyboard focus on this person's heart in the grid (Undo).
   */
  const setPick = useCallback((id: string, selected: boolean, from: PickSource, focusHeart = false) => {
    if (!data?.allow_selections) return;
    const sub = data.submissions.find((s) => s.id === id);
    if (!sub || sub.selected === selected) return;

    if (focusHeart) {
      focusAfter.current = { heart: id };
    } else if (!selected && from === "grid" && onlyPicks && document.activeElement?.getAttribute("data-pick-id") === id) {
      // "Your picks" is on, so this card leaves the grid with keyboard focus
      // on its heart: hand focus to the next pick's heart, else the one
      // before, else the "Your picks" button.
      const picks = everyone.filter((s) => s.selected);
      const at = picks.findIndex((s) => s.id === id);
      const neighbour = picks[at + 1] ?? picks[at - 1];
      focusAfter.current = neighbour ? { heart: neighbour.id } : "picksFilter";
    }

    // Save a half-typed note first: un-hearting hides the field.
    notes.commit(id);

    const tap = (pickTaps.current.get(id) ?? 0) + 1;
    pickTaps.current.set(id, tap);
    pickFailed.current.delete(id);
    clearPickError(id);
    applyPick(id, selected);
    if (selected) setBounceId(id);

    // Their last "removed" toast is out of date now (its Undo would do nothing).
    const staleUndo = undoToasts.current.get(id);
    if (staleUndo !== undefined) {
      toast.dismiss(staleUndo);
      pickToasts.current.delete(staleUndo);
      undoToasts.current.delete(id);
    }

    const name = sub.first_name;
    let undoToast: number | null = null;
    if (!selected && from === "grid") {
      undoToast = toast(`${name} removed from your picks`, {
        action: { label: "Undo", onClick: () => setPickRef.current(id, true, "grid", true) },
      });
      pickToasts.current.add(undoToast);
      undoToasts.current.set(id, undoToast);
    }

    write(id, { selected }).then((result) => {
      if (result.ok) {
        savedPicks.current.set(id, selected);
        if (pickTaps.current.get(id) === tap) {
          pickFailed.current.delete(id);
          clearPickError(id);
        }
        return;
      }
      if (undoToast !== null) {
        toast.dismiss(undoToast);
        if (undoToasts.current.get(id) === undoToast) undoToasts.current.delete(id);
      }
      if (result.dead) {
        handleWriteResult(result);
        return;
      }
      // A newer tap on this person is in charge of what the heart shows.
      if (pickTaps.current.get(id) === tap) applyPick(id, savedPicks.current.get(id) ?? !selected);
      if (result.selectionsOff) {
        // The agency switched picks off: the heart shows what was saved before.
        handleWriteResult(result);
        return;
      }
      if (pickTaps.current.get(id) !== tap) return;
      // Picks were switched off meanwhile: that message says it all.
      if (selectionsOffShown.current) return;
      // One message for both: this one's Try again saves their note as well.
      pickFailed.current.add(id);
      dismissNoteToast(id);
      if (result.gone) {
        pickToasts.current.add(toast(`Couldn't save. ${name} is no longer on this shortlist.`, { tone: "error" }));
        return;
      }
      setPickErrors((prev) => ({ ...prev, [id]: selected }));
      if (!pickOnScreen(id)) {
        pickToasts.current.add(
          toast(`Couldn't save your pick of ${name}. Check your connection.`, {
            tone: "error",
            action: { label: "Try again", onClick: () => setPickRef.current(id, selected, from) },
          }),
        );
      }
    });
    // pickOnScreen reads the latest screen from a ref.
  }, [data, everyone, onlyPicks, notes, write, handleWriteResult, applyPick, toast, dismissNoteToast, clearPickError]);

  useEffect(() => {
    setPickRef.current = setPick;
  });

  const toggleSelection = useCallback((id: string, from: PickSource) => {
    const sub = data?.submissions.find((s) => s.id === id);
    if (sub) setPick(id, !sub.selected, from);
  }, [data, setPick]);

  /**
   * The "Couldn't save your pick. Try again" line for a person whose pick
   * failed. Try again counts as a tap where the line is showing.
   */
  const pickNoticeFor = useCallback((id: string, where: PickSource): Notice | null => {
    const wanted = pickErrors[id];
    if (wanted === undefined || !data?.allow_selections) return null;
    return {
      message: "Couldn't save your pick.",
      tone: "error",
      action: { label: "Try again", onClick: () => setPick(id, wanted, where) },
    };
  }, [pickErrors, data, setPick]);

  if (dead) {
    return <DeadLinkPage reason={dead} note={deadNote} />;
  }

  if (status === "loading" && !data) {
    return <ShortlistSkeleton />;
  }

  if (status === "error" || !data) {
    return (
      <div className="min-h-dvh bg-white">
        <ShortlistHeader />
        <main id="main" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
          <ErrorState
            title="Couldn't load the shortlist."
            message="Check your connection and try again."
            onRetry={retry}
          />
        </main>
      </div>
    );
  }

  if (data.submissions.length === 0) {
    return (
      <StatePage
        logoHref={null}
        title="No one on this shortlist yet"
        message="We're still putting it together. Check back soon."
        secondary={{ label: "Email Nice People", href: "mailto:info@nicepeople.au" }}
      />
    );
  }

  const selectedCount = data.submissions.filter((s) => s.selected).length;

  const picksSheet = (
    <PicksSheet
      open={picksOpen}
      onClose={() => closePicks()}
      people={sheetIds
        .map((id) => everyone.find((s) => s.id === id))
        .filter((s): s is ShortlistPerson => Boolean(s))}
      pickedCount={selectedCount}
      notes={notes}
      onTogglePick={(id) => toggleSelection(id, "sheet")}
      pickNoticeFor={(id) => pickNoticeFor(id, "sheet")}
      onOpenPerson={(id) => {
        // Once the sheet's history entry has gone, so one Back still goes to the grid.
        closePicks(() => (active ? showPerson(id) : openPerson(id)));
      }}
      onlyPicks={onlyPicks}
      onShowOnlyPicks={() => {
        setOnlyPicks(true);
        // The grid gets shorter: start it from the top, filter in view.
        closePicks(active ? undefined : () => setPicksFilterShown((n) => n + 1));
      }}
    />
  );

  // ========== DETAIL VIEW ==========
  if (active) {
    const prev = activeIndex > 0 ? ordered[activeIndex - 1] : null;
    const next = activeIndex < ordered.length - 1 ? ordered[activeIndex + 1] : null;
    return (
      <>
        {picksSheet}
        <PersonView
          person={active}
          index={activeIndex}
          total={ordered.length}
          onBack={closePerson}
          onPrev={prev ? () => showPerson(prev.id) : null}
          onNext={next ? () => showPerson(next.id) : null}
          canPick={data.allow_selections}
          onTogglePick={() => toggleSelection(active.id, "person")}
          bounce={bounceId === active.id}
          onBounceEnd={() => setBounceId(null)}
          note={{
            value: notes.valueFor(active.id, active.selection_note),
            status: notes.statusFor(active.id),
            onChange: (text) => notes.change(active.id, text),
            onCommit: () => notes.commit(active.id),
            onRetry: () => notes.retry(active.id),
          }}
          picksCount={selectedCount}
          onOpenPicks={openPicks}
          pickNotice={pickNoticeFor(active.id, "person")}
        />
      </>
    );
  }

  // ========== GRID VIEW ==========
  const visibleGroups = onlyPicks
    ? groups.map((g) => ({ ...g, people: g.people.filter((s) => s.selected) })).filter((g) => g.people.length > 0)
    : groups;
  // Role headings only when people are split into roles.
  const showRoleHeadings = groups.length > 1 || groups[0]?.role !== null;
  const peopleCount = data.submissions.length;

  return (
    <div className="min-h-dvh bg-white">
      {picksSheet}
      <ShortlistHeader />

      <main
        id="main"
        className={`mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 ${
          data.allow_selections && selectedCount > 0 ? "pb-[calc(7rem+env(safe-area-inset-bottom))]" : "pb-12"
        }`}
      >
        <div className="mb-6 sm:mb-8">
          <h1 className="text-xl font-semibold text-nice-black">{data.job.title}</h1>
          <p className="mt-1 text-[13px] text-neutral-500">
            {peopleCount} {peopleCount === 1 ? "person" : "people"}
          </p>
          <p className="mt-3 max-w-xl text-sm text-neutral-600">
            {data.allow_selections ? (
              <>
                Tap the <HeartIcon filled className="inline-block size-3.5 -mt-0.5 text-red-400" />
                <span className="sr-only">heart</span> on anyone you like and add a note if you want. Your
                picks save automatically and we can see them.
              </>
            ) : (
              "This shortlist is view only."
            )}
          </p>
          {data.job.description?.trim() && (
            <details className="group mt-1 max-w-xl text-sm">
              <summary className="-ml-1 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md px-1 font-medium text-nice-black [&::-webkit-details-marker]:hidden">
                <ChevronRightIcon className="size-4 text-neutral-500 transition-transform group-open:rotate-90" />
                Brief
              </summary>
              <p className="whitespace-pre-line pb-1 pl-5 text-neutral-600">{data.job.description.trim()}</p>
            </details>
          )}
        </div>

        {data.allow_selections && (selectedCount > 0 || onlyPicks) && (
          <div className="segmented mb-6" role="group" aria-label="Show">
            <button type="button" aria-pressed={!onlyPicks} onClick={() => setOnlyPicks(false)}>
              Everyone <span className="ml-1 tabular-nums opacity-70">{peopleCount}</span>
            </button>
            <button ref={picksFilterButton} type="button" aria-pressed={onlyPicks} onClick={() => setOnlyPicks(true)}>
              Your picks <span className="ml-1 tabular-nums opacity-70">{selectedCount}</span>
            </button>
          </div>
        )}

        {onlyPicks && visibleGroups.length === 0 && (
          <div className="rounded-xl border border-nice-border px-6 py-10 text-center">
            <p className="text-sm text-neutral-600">No picks yet.</p>
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => setOnlyPicks(false)}>
              Show everyone
            </button>
          </div>
        )}

        {visibleGroups.map((group) => (
          <section
            key={group.key}
            aria-labelledby={showRoleHeadings ? `role-${group.key}` : undefined}
            className="mb-10 last:mb-0 sm:mb-12"
          >
            {showRoleHeadings && (
              <h2 id={`role-${group.key}`} className="mb-4 text-base font-semibold text-nice-black">
                {group.role ?? "Other"}
                <span className="ml-2 text-[13px] font-normal text-neutral-500">
                  {group.people.length} {group.people.length === 1 ? "person" : "people"}
                </span>
              </h2>
            )}
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8 lg:grid-cols-3">
              {group.people.map((s, i) => (
                <PersonCard
                  key={s.id}
                  person={s}
                  index={i}
                  intro={!introDone}
                  canPick={data.allow_selections}
                  bounce={bounceId === s.id}
                  onOpen={() => openPerson(s.id)}
                  onTogglePick={() => toggleSelection(s.id, "grid")}
                  onBounceEnd={() => setBounceId(null)}
                />
              ))}
            </ul>
          </section>
        ))}
      </main>

      {/* Floating picks button: opens the review sheet. One line on any
          phone: centred with left-1/2, it would otherwise shrink to half the
          screen and wrap on a small one. */}
      {data.allow_selections && selectedCount > 0 && (
        <button
          ref={setPicksButton}
          type="button"
          onClick={openPicks}
          aria-haspopup="dialog"
          className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 inline-flex h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-nice-black px-5 text-sm font-medium text-white shadow-lg animate-fade-in hover:bg-neutral-800"
        >
          <HeartIcon filled className="size-4 text-red-400" />
          Review picks · <span className="tabular-nums">{selectedCount}</span>
        </button>
      )}
    </div>
  );
}
