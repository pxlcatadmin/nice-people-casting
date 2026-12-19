"use client";

import { Suspense, useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, useSyncExternalStore } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AdminLink } from "@/components/AdminNav";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { useConfirm, useToast } from "@/components/ui/UIProvider";
import { overlayEntryState } from "@/components/ui/overlayHistory";
import {
  STATUSES,
  fullName,
  hiddenPhotos,
  instagramHandle,
  parseRoleFromNotes,
  roleTheme,
  shownPhotos,
  statusMessage,
  type Status,
  type Submission,
} from "@/components/job/model";
import { castingStore } from "@/components/job/castingStore";
import { BookRejectButtons, ShortlistButton, StatusBadge } from "@/components/job/StatusControls";
import { NotesField } from "@/components/job/NotesField";
import { JobStatusMenu, MoreMenu, ShareIcon } from "@/components/job/HeaderControls";
import { useMediaQuery } from "@/components/job/useMediaQuery";
import { JobViewSkeleton } from "@/components/job/JobSkeletons";
import { RegistrationSummary, SubmissionDetails } from "@/components/job/SubmissionDetails";
import { SelfTape } from "@/components/job/SelfTape";
import { PhotoStrip, PhotoViewer } from "@/components/job/Photos";
import { dropPhotosExcept, loadPhoto } from "@/components/job/photoLoader";
import { PhoneReviewBar } from "@/components/job/PhoneReviewBar";
import { ShareModal } from "@/components/job/ShareModal";
import { PickBadge, PickNotes, type Pick } from "@/components/job/ClientPicks";
import { ApplicantGrid } from "@/components/job/ApplicantGrid";
import { ApplicantTable } from "@/components/job/ApplicantTable";
import { BulkBar } from "@/components/job/BulkBar";
import { ShortcutsSheet } from "@/components/job/ShortcutsSheet";
import { NewDot } from "@/components/job/NewDot";
import { JobNotFound } from "@/components/job/JobNotFound";
import {
  buildCsv,
  downloadCsv,
  localDate,
  matchesSearch,
  parseSort,
  slugPart,
  sortList,
  sortParam,
  type Sort,
  type SortKey,
} from "@/components/job/list";
import type { VideoShape } from "@/components/VideoEmbed";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { usePageTitle } from "@/components/ui/usePageTitle";
import { useToastOffset } from "@/components/ui/useToastOffset";
import { onClientLink } from "@/lib/shortlist-visibility";

type ViewMode = "slideshow" | "grid" | "table";
const VIEWS: ViewMode[] = ["slideshow", "grid", "table"];
const parseView = (v: string | null): ViewMode => (VIEWS.includes(v as ViewMode) ? (v as ViewMode) : "slideshow");
/** In a history entry's state: the view this page was on when the entry was added. */
const FROM_KEY = "npJobFrom";
/** In a history entry's state: which of this page's entries it is. */
const ENTRY_KEY = "npJobEntry";
const newEntryId = () => Math.random().toString(36).slice(2, 10);
/**
 * The address each of this page's entries is waiting for (see "Address bar"
 * below), until it's written. Back or Forward within a moment of moving to
 * someone leaves it unwritten; coming back to that entry then opens the person
 * you were on, not the one its address still has. Outside the page, so it also
 * works after Back to another page and Forward again.
 */
const unwritten = new Map<string, string>();

/**
 * Remembered per casting for this tab (sessionStorage).
 * url / bar / at: the address waiting to be written, what the address bar showed
 * then, and when. A reload straight after moving to someone (before the address
 * caught up) opens them, not the person before.
 * viewed / view: the person you were last on (in any view), and the view you
 * were last on. list / y: how far down Grid or Table you were, and for which list
 * (view, filters, search and sort), so a reload or coming back keeps your place.
 */
type Memory = { url?: string; bar?: string; at?: number; viewed?: string; view?: ViewMode; list?: string; y?: number };
const memoryKey = (jobId: string) => `np_job_${jobId}`;
function readMemory(jobId: string): Memory {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(memoryKey(jobId)) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
function writeMemory(jobId: string, patch: Memory) {
  try {
    window.sessionStorage.setItem(memoryKey(jobId), JSON.stringify({ ...readMemory(jobId), ...patch }));
  } catch {
    /* private mode: nothing to remember */
  }
}
/**
 * Keeps where the page has just been scrolled to. A casting opened from a link
 * inside the site can show everything in its first paint (from this tab's copy),
 * and Next then puts the top of the page in view, after this page's own scroll:
 * scroll back once it has.
 */
function holdScroll() {
  const y = window.scrollY;
  if (y <= 0) return;
  requestAnimationFrame(() => {
    if (window.scrollY === 0) window.scrollTo(0, y);
  });
}
/** How this page got here: "reload", "back_forward" or "navigate" when the tab loaded it, "app" when the site moved to it. */
let documentArrival: string | null = null;
function arrival() {
  if (documentArrival !== null) return "app";
  const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  let loadedHere = false;
  try {
    loadedHere = !!entry && new URL(entry.name).pathname === window.location.pathname;
  } catch {
    /* no entry */
  }
  documentArrival = loadedHere ? entry!.type : "app";
  return documentArrival;
}
/**
 * Opened afresh from an address typed or pasted, a bookmark or a link, rather
 * than Back. Back after reloading the slideshow also loads the page anew as a
 * "navigate", but with the slideshow's entry still ahead of it; a new address
 * leaves nothing ahead.
 */
function openedFromLink(how: string) {
  const nav = (window as unknown as { navigation?: { canGoForward?: boolean } }).navigation;
  return how === "navigate" && nav?.canGoForward === false;
}

// The job review page (/admin/<id>). page.tsx renders it once it has made sure
// the casting exists. useSearchParams needs a Suspense boundary above it.
export default function JobReviewPage() {
  return (
    <Suspense fallback={null}>
      <JobReview />
    </Suspense>
  );
}

function JobReview() {
  const jobId = String(useParams().jobId ?? "");
  // View, person, filters, search and sort live in the address, so a reload or a
  // link sent to a colleague opens exactly here. Read once; written back below.
  const searchParams = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  // Height of the sticky admin header plus the job bar, so the desktop slideshow
  // fills exactly the rest of the screen.
  const [chrome, setChrome] = useState(110);
  const jobBarRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = new ResizeObserver(() => setChrome(57 + el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The Castings link goes back in history when you came from the list, so the
  // list keeps its sort and scroll position. With a note not saved yet it's an
  // ordinary AdminLink, like the tabs: the browser asks before leaving.
  const backToCastings = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (store.unsavedNotes.size > 0) return;
    try {
      // The Navigation API knows the previous page even after in-app navigation;
      // document.referrer only knows the page this tab first loaded from.
      // Switching views adds entries for this page, so step back over those too.
      const nav = (window as unknown as { navigation?: { currentEntry?: { index: number }; entries?: () => { url: string | null }[] } }).navigation;
      const index = nav?.currentEntry?.index ?? -1;
      const entries = nav?.entries?.() ?? [];
      let back = index - 1;
      while (back >= 0 && entries[back]?.url && new URL(entries[back].url!).pathname === window.location.pathname) back -= 1;
      const prevUrl = back >= 0 ? entries[back]?.url : index === -1 ? document.referrer || null : null;
      const prev = prevUrl ? new URL(prevUrl) : null;
      if (prev && prev.origin === window.location.origin && prev.pathname === "/admin") {
        e.preventDefault();
        if (back >= 0) window.history.go(back - index);
        else router.back();
      }
    } catch {
      /* fall through to the link */
    }
  };
  // The casting and its applicants live in this tab's copy of the casting
  // (castingStore), so opening it again shows them at once, and every change
  // here keeps that copy right, even one that finishes saving after you've left.
  const store = useMemo(() => castingStore(jobId), [jobId]);
  const data = useSyncExternalStore(store.subscribe, store.get, store.get);
  const { job, submissions, savedNotes, notesSending, shareLinks } = data;
  const { setJob, setSubmissions, setSavedNotes, setNotesSending } = store;
  // Who is on screen in the slideshow. Tracked by id so the same person stays up
  // when the list around them changes; the index is the fallback for when they
  // drop out of the list (un-shortlisted under the Shortlisted filter, deleted):
  // the slideshow then shows whoever took their place, or the new last person.
  const [cursor, setCursor] = useState<{ id: string | null; index: number }>(() => ({
    id: searchParams.get("p"),
    index: 0,
  }));
  // Which photo of which person is in the main viewer.
  const [photoCursor, setPhotoCursor] = useState<{ id: string | null; index: number }>({ id: null, index: 0 });
  // Photo upload in progress (one at a time), and the last upload message,
  // both tied to the person so they don't follow you to the next one.
  const [upload, setUpload] = useState<{ id: string; count: number; progress: number } | null>(null);
  const [photoNote, setPhotoNote] = useState<{ id: string; text: string } | null>(null);
  // Whose hidden-photos list is open, and Video vs Photos for self-tape people.
  const [hiddenOpenFor, setHiddenOpenFor] = useState<string | null>(null);
  const [mediaTab, setMediaTab] = useState<{ id: string; tab: "video" | "photos" } | null>(null);
  // Portrait / Landscape picked for a self tape, by submission, for this visit.
  const [tapeShapes, setTapeShapes] = useState<Record<string, VideoShape>>({});
  const [viewMode, setViewMode] = useState<ViewMode>(() => parseView(searchParams.get("view")));
  const [filterStatus, setFilterStatus] = useState(() => searchParams.get("status") || "all");
  const [filterRole, setFilterRole] = useState(() => searchParams.get("role") || "all");
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [sort, setSort] = useState<Sort>(() => parseSort(searchParams.get("sort")));
  // Ticked in Grid or Table, for the bulk bar.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [showShortcuts, setShowShortcuts] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const availableRoles = useMemo(() => {
    const roles = new Set<string>();
    submissions.forEach((s) => {
      const r = parseRoleFromNotes(s.admin_notes);
      if (r) roles.add(r);
    });
    return Array.from(roles).sort();
  }, [submissions]);
  // Share links: shown in the Share modal, and their client picks in every view.
  const [showShareModal, setShowShareModal] = useState(false);
  const [linksState, setLinksState] = useState<"loading" | "ready" | "error">(() =>
    store.get().linksLoaded ? "ready" : "loading"
  );

  // ---- Loading ------------------------------------------------------------
  // A casting opened before in this tab shows what it had straight away, and a
  // fresh copy loads behind it and updates it in place. Opened for the first
  // time, the header comes from the castings list's copy (if you came from the
  // list) while the applicants load.
  // "notfound" only when the castings list loaded and this id isn't in it, so a
  // mistyped or deleted casting never looks like one nobody applied to.
  const [loadFailed, setLoadFailed] = useState(false);
  const loadState: "loading" | "ready" | "error" | "notfound" = data.missing
    ? "notfound"
    : data.loaded
      ? "ready"
      : loadFailed
        ? "error"
        : "loading";
  // When you last opened this casting (before now). People who applied after it
  // get a dot. Read once per visit, then moved on to now.
  const lastVisit = useRef<string | null | undefined>(undefined);
  const [sinceLastVisit, setSinceLastVisit] = useState<string | null>(null);

  const signIn = useCallback(() => {
    const here = window.location.pathname + window.location.search;
    router.replace(`/admin?next=${encodeURIComponent(here)}`);
  }, [router]);

  // Loads keep going after you leave (they keep the copy right), but only the
  // page on screen acts on how they went.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const load = useCallback(() => {
    store.refresh().then((result) => {
      if (!mounted.current) return;
      if (result === "signedout") signIn();
      else setLoadFailed(result === "error");
    });
  }, [store, signIn]);

  // The castings list's copy of this casting, before the first paint.
  useLayoutEffect(() => {
    store.showListCopy();
  }, [store]);
  useEffect(() => {
    if (!store.fresh()) load();
  }, [store, load]);

  useLayoutEffect(() => {
    if (loadState !== "ready" || lastVisit.current !== undefined) return;
    const key = `np_seen_job_${jobId}`;
    try {
      lastVisit.current = window.localStorage.getItem(key);
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      lastVisit.current = null;
    }
    setSinceLastVisit(lastVisit.current);
  }, [loadState, jobId]);

  const retryLoad = () => {
    setLoadFailed(false);
    load();
  };

  // Applied after your last visit to this casting.
  const isNewSinceVisit = useCallback(
    (s: Submission) => !!sinceLastVisit && s.created_at > sinceLastVisit,
    [sinceLastVisit]
  );
  const newSinceVisitCount = useMemo(
    () => submissions.filter(isNewSinceVisit).length,
    [submissions, isNewSinceVisit]
  );

  usePageTitle(loadState === "notfound" ? "Casting not found" : job?.title);

  // Client picks from every share link, by person ("Picked by Sarah"). A pick
  // counts while that person is on the client links (shortlisted or booked, the
  // same rule as the client page), going by their status here and now, so a
  // change on this page shows at once and the numbers match the Share modal.
  // Picks of people moved back to New or rejected stay, greyed out.
  const onLinkIds = useMemo(
    () => new Set(submissions.filter((s) => onClientLink(s.status)).map((s) => s.id)),
    [submissions]
  );
  const picksBySubmission = useMemo(() => {
    const map = new Map<string, Pick[]>();
    shareLinks.forEach((link) =>
      link.selections.forEach((p) => {
        const list = map.get(p.submission_id) ?? [];
        list.push({ client: link.client_name.trim() || "client", note: p.note, current: onLinkIds.has(p.submission_id) });
        map.set(p.submission_id, list);
      })
    );
    return map;
  }, [shareLinks, onLinkIds]);
  const hasCurrentPick = useCallback(
    (id: string) => !!picksBySubmission.get(id)?.some((p) => p.current),
    [picksBySubmission]
  );
  const nameOf = useCallback(
    (id: string) => {
      const s = submissions.find((x) => x.id === id);
      return s ? fullName(s) : null;
    },
    [submissions]
  );

  const roleFiltered = useMemo(
    () =>
      filterRole === "all"
        ? submissions
        : submissions.filter((s) => parseRoleFromNotes(s.admin_notes) === filterRole),
    [submissions, filterRole]
  );
  const statusCounts = useMemo(() => {
    const counts: Record<Status, number> = { new: 0, shortlisted: 0, booked: 0, rejected: 0 };
    roleFiltered.forEach((s) => {
      if (s.status in counts) counts[s.status] += 1;
    });
    return counts;
  }, [roleFiltered]);
  const pickedCount = useMemo(() => roleFiltered.filter((s) => hasCurrentPick(s.id)).length, [roleFiltered, hasCurrentPick]);
  // What's on screen, in order: status/picks filter, then search, then sort.
  const listFor = useCallback(
    (status: string, role: string, q: string) => {
      const byRole = role === "all" ? submissions : submissions.filter((s) => parseRoleFromNotes(s.admin_notes) === role);
      const byStatus =
        status === "all"
          ? byRole
          : status === "picked"
            ? byRole.filter((s) => hasCurrentPick(s.id))
            : byRole.filter((s) => s.status === status);
      const text = q.trim();
      return sortList(text ? byStatus.filter((s) => matchesSearch(s, text)) : byStatus, sort);
    },
    [submissions, hasCurrentPick, sort]
  );
  const filtered = useMemo(() => listFor(filterStatus, filterRole, query), [listFor, filterStatus, filterRole, query]);
  /** Grid or Table as you have it: where you were in it is remembered per list. */
  const listKey = [viewMode, filterStatus, filterRole, query.trim(), sortParam(sort) ?? ""].join("|");
  const picksFor = useCallback((id: string) => picksBySubmission.get(id), [picksBySubmission]);

  const currentIndex = useMemo(() => {
    if (filtered.length === 0) return 0;
    const byId = cursor.id ? filtered.findIndex((s) => s.id === cursor.id) : -1;
    return byId !== -1 ? byId : Math.min(cursor.index, filtered.length - 1);
  }, [filtered, cursor]);
  const current: Submission | undefined = filtered[currentIndex];
  // Same curated order the strip shows and the client receives.
  const currentPhotos = current ? shownPhotos(current) : [];
  const currentPhoto =
    current && photoCursor.id === current.id
      ? Math.max(0, Math.min(photoCursor.index, currentPhotos.length - 1))
      : 0;

  // A new person starts at the top of the details, never mid-way down the last one's.
  const panelRef = useRef<HTMLDivElement>(null);
  const currentId = current?.id;
  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [currentId]);
  // The desktop slideshow fills the screen, so the photo strip (and a self
  // tape's controls) sit along its bottom edge, where toasts appear. Lift the
  // toasts just above them, so an Undo never covers Make first or Hide from
  // client. On phones and tablets the review bar does it, while the strip is
  // scrolled to just above the bar.
  const [mediaEl, setMediaEl] = useState<HTMLDivElement | null>(null);
  const [toastLift, setToastLift] = useState<number | null>(null);
  useEffect(() => {
    if (!mediaEl || !isDesktop) return;
    const anchors = () => mediaEl.querySelectorAll<HTMLElement>("[data-toast-above]");
    const measure = () => {
      let top = Infinity;
      anchors().forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.height > 0) top = Math.min(top, r.top);
      });
      setToastLift(top === Infinity ? null : Math.max(0, Math.ceil(window.innerHeight - top + 16)));
    };
    // The strip grows (hidden photos, uploads) and is swapped per person, and
    // the self tape comes and goes: watch both, and the window size.
    const resize = new ResizeObserver(measure);
    const watch = () => {
      resize.disconnect();
      resize.observe(mediaEl);
      anchors().forEach((el) => resize.observe(el));
      measure();
    };
    const mutations = new MutationObserver(watch);
    mutations.observe(mediaEl, { childList: true, subtree: true });
    const frame = requestAnimationFrame(watch);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", measure);
      setToastLift(null);
    };
  }, [mediaEl, isDesktop]);
  useToastOffset(isDesktop && viewMode === "slideshow" ? toastLift : null);

  // On phones the whole page scrolls: bring the next person's photo back into
  // view if you'd scrolled down to their details (not on first load).
  const slideshowRef = useRef<HTMLDivElement>(null);
  const lastPersonId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = lastPersonId.current;
    lastPersonId.current = currentId;
    if (!prev || !currentId || prev === currentId || isDesktop) return;
    const el = slideshowRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 56;
    if (window.scrollY > top) window.scrollTo({ top });
  }, [currentId, isDesktop]);
  // Opening the slideshow on a phone (the page, or a person from Grid or Table):
  // the casting's title and filters scroll up out of the way, so the name and the
  // whole photo fit between the top bar and the buttons at the bottom. They're
  // just above when you scroll up.
  const openedSlideshow = useRef(false);
  useLayoutEffect(() => {
    if (viewMode !== "slideshow") {
      openedSlideshow.current = false;
      return;
    }
    if (loadState !== "ready" || openedSlideshow.current || !current) return;
    openedSlideshow.current = true;
    const el = slideshowRef.current;
    if (!el || window.matchMedia("(min-width: 1024px)").matches) return;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 56) });
    holdScroll();
  }, [viewMode, loadState, current]);

  const goToIndex = useCallback(
    (index: number) => {
      if (filtered.length === 0) return;
      const i = Math.max(0, Math.min(index, filtered.length - 1));
      setCursor({ id: filtered[i].id, index: i });
    },
    [filtered]
  );
  const setCurrentPhoto = (update: number | ((i: number) => number)) => {
    if (!current) return;
    const next = typeof update === "function" ? update(currentPhoto) : update;
    setPhotoCursor({ id: current.id, index: next });
  };
  // A filter or search change stays on the person you're on if they're still in
  // the list; otherwise it moves to the next one after them (in everyone's order),
  // or the one before if nobody after them matches. With nobody left it keeps them,
  // so clearing the filter brings them back. It also drops the selection, so a
  // bulk action never hits people you can't see.
  const keepPlace = (status: string, role: string, q: string) => {
    setSelected(new Set());
    const id = current?.id ?? cursor.id;
    if (!id) return;
    const next = listFor(status, role, q);
    const at = next.findIndex((s) => s.id === id);
    if (at !== -1 || next.length === 0) {
      setCursor({ id, index: Math.max(at, 0) });
      return;
    }
    const everyone = sortList(submissions, sort);
    const from = everyone.findIndex((s) => s.id === id);
    const inNext = new Set(next.map((s) => s.id));
    const after = from === -1 ? undefined : everyone.slice(from + 1).find((s) => inNext.has(s.id));
    const before = from === -1 ? undefined : everyone.slice(0, from).reverse().find((s) => inNext.has(s.id));
    const pick = after ?? before ?? next[0];
    setCursor({ id: pick.id, index: next.indexOf(pick) });
  };
  const changeFilterStatus = (value: string) => {
    setFilterStatus(value);
    keepPlace(value, filterRole, query);
  };
  const changeFilterRole = (value: string) => {
    setFilterRole(value);
    keepPlace(filterStatus, value, query);
  };
  const changeQuery = (value: string) => {
    setQuery(value);
    keepPlace(filterStatus, filterRole, value);
  };
  const changeSort = (key: SortKey) => {
    // Ascending, then descending, then back to newest applicant first.
    setSort((prev) => (prev?.key !== key ? { key, dir: "asc" } : prev.dir === "asc" ? { key, dir: "desc" } : null));
  };

  // ---- Address bar ----------------------------------------------------------
  // Switching view adds a history entry (Back returns to the grid you came
  // from); everything else just updates the current one, once you've stopped
  // for a moment. Safari refuses more than 100 address changes in 10 seconds
  // (and Next adds one of its own to each), so writing on every person while
  // skimming broke the page after about 50 faces. A change still waiting is
  // written before a new entry, before a link is followed and when the tab is
  // hidden or closed. Back leaves it for its own entry (in `unwritten`), so it
  // never lands on the entry you went to.
  const pushNextUrl = useRef<ViewMode | null>(null);
  const pendingUrl = useRef<string | null>(null);
  const urlTimer = useRef<number | undefined>(undefined);
  // The entry this page is on (ENTRY_KEY), so a change Back left unwritten finds it again.
  const entryId = useRef<string | null>(null);
  const flushUrl = useCallback(() => {
    window.clearTimeout(urlTimer.current);
    urlTimer.current = undefined;
    const url = pendingUrl.current;
    pendingUrl.current = null;
    if (!url) return;
    const entry = entryId.current ?? window.history.state?.[ENTRY_KEY];
    if (url !== window.location.pathname + window.location.search) {
      // Keeps an open dialog's history entry marked, so closing it still steps
      // back off it, and keeps which view this entry was opened from.
      const from = window.history.state?.[FROM_KEY];
      try {
        window.history.replaceState(
          { ...overlayEntryState(), ...(from ? { [FROM_KEY]: from } : {}), ...(entry ? { [ENTRY_KEY]: entry } : {}) },
          "",
          url
        );
      } catch {
        /* Safari's limit: the address just keeps the last person it had */
        return;
      }
    }
    if (entry) unwritten.delete(entry);
  }, []);
  const changeView = (mode: ViewMode) => {
    if (mode === viewMode) return;
    if (viewMode !== "slideshow") writeMemory(jobId, { list: listKey, y: window.scrollY });
    pushNextUrl.current = viewMode;
    setViewMode(mode);
    if (mode === "slideshow") {
      setSelected(new Set());
      window.scrollTo(0, 0);
    }
  };
  // This page puts the scroll back itself (see below); the browser's own restore
  // would jump to wherever the slideshow was.
  useEffect(() => {
    window.history.scrollRestoration = "manual";
    return () => {
      // Whichever entry is current by now (the list or the website board after
      // leaving): the browser's own handling again. Not whatever it was when this
      // page opened: on an entry this page had already marked (after Forward or a
      // reload) that's "manual" too, and the next page would keep it.
      window.history.scrollRestoration = "auto";
    };
  }, []);
  const openPerson = (index: number) => {
    goToIndex(index);
    changeView("slideshow");
  };
  // Grid or Table, whichever you used last (the phone bar's back button shows which).
  const [listView, setListView] = useState<"grid" | "table">(() => (viewMode === "table" ? "table" : "grid"));
  if (viewMode !== "slideshow" && viewMode !== listView) setListView(viewMode);
  // From the slideshow back to Grid or Table: a real Back step when that's where
  // you came from, so this and the browser's Back go to the same place.
  const backToList = () => {
    const from = window.history.state?.[FROM_KEY];
    if (from === "grid" || from === "table") {
      flushUrl();
      window.history.back();
    } else {
      changeView(listView);
    }
  };
  useEffect(() => {
    if (loadState !== "ready") return;
    const params = new URLSearchParams();
    if (viewMode !== "slideshow") params.set("view", viewMode);
    if (currentId) params.set("p", currentId);
    if (filterStatus !== "all") params.set("status", filterStatus);
    if (filterRole !== "all") params.set("role", filterRole);
    if (query.trim()) params.set("q", query.trim());
    const sortValue = sortParam(sort);
    if (sortValue) params.set("sort", sortValue);
    const search = params.toString();
    const url = `${window.location.pathname}${search ? `?${search}` : ""}`;
    const from = pushNextUrl.current;
    pushNextUrl.current = null;
    if (from) {
      // The entry you're leaving keeps the person you were on.
      flushUrl();
      if (url === window.location.pathname + window.location.search) return;
      const entry = newEntryId();
      try {
        window.history.pushState({ [FROM_KEY]: from, [ENTRY_KEY]: entry }, "", url);
        entryId.current = entry;
      } catch {
        /* Safari's limit: the view still changes, without its own Back step */
      }
      return;
    }
    const bar = window.location.pathname + window.location.search;
    if (url === (pendingUrl.current ?? bar)) return;
    pendingUrl.current = url;
    if (entryId.current) unwritten.set(entryId.current, url);
    window.clearTimeout(urlTimer.current);
    urlTimer.current = window.setTimeout(flushUrl, 400);
    writeMemory(jobId, { url, bar, at: Date.now() });
  }, [loadState, viewMode, currentId, filterStatus, filterRole, query, sort, flushUrl, jobId]);
  // A reload straight after a move, before the address caught up: open where you were.
  const arrived = useRef(false);
  // Grid or Table opening as a fresh page with someone else in the address than
  // the person you were last on (Back after reloading the slideshow loads the
  // page again, with the address that entry had): show and outline that person.
  const backFromSlideshow = useRef(false);
  // A link or bookmark to Grid or Table with someone in it: that person, put in view.
  const fromLink = useRef(false);
  useLayoutEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    const how = arrival();
    const memory = readMemory(jobId);
    const bar = window.location.pathname + window.location.search;
    // Mark this entry as one of this page's (once; it keeps the mark).
    const state = window.history.state;
    let entry: string | undefined = state?.[ENTRY_KEY];
    if (!entry) {
      entry = newEntryId();
      try {
        window.history.replaceState({ ...state, [ENTRY_KEY]: entry }, "", window.location.href);
      } catch {
        /* Safari's limit: Back within a moment of moving may show the person before */
      }
    }
    entryId.current = entry;
    // Back to another page within a moment of moving to someone, then Forward:
    // open that person, and put them in the address.
    const missed = unwritten.get(entry);
    if (missed) {
      pendingUrl.current = missed;
      flushUrl();
    }
    if (missed && missed !== bar) {
      const p = new URL(missed, window.location.origin).searchParams;
      setViewMode(parseView(p.get("view")));
      setFilterStatus(p.get("status") || "all");
      setFilterRole(p.get("role") || "all");
      setQuery(p.get("q") || "");
      setSort(parseSort(p.get("sort")));
      setCursor({ id: p.get("p"), index: 0 });
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const view = parseView(params.get("view"));
    if (view !== "slideshow" && memory.viewed) {
      if (memory.viewed !== params.get("p")) {
        if (params.get("p") && openedFromLink(how)) fromLink.current = true;
        else {
          backFromSlideshow.current = true;
          setCursor({ id: memory.viewed, index: 0 });
        }
      } else if (how !== "reload" && memory.view === "slideshow") {
        backFromSlideshow.current = true;
      }
    }
    if (how !== "reload" || !memory.url || memory.bar !== bar || memory.url === bar) return;
    if (Date.now() - (memory.at ?? 0) > 2000) return;
    writeMemory(jobId, { url: undefined, bar: undefined, at: undefined });
    const p = new URL(memory.url, window.location.origin).searchParams;
    setViewMode(parseView(p.get("view")));
    setFilterStatus(p.get("status") || "all");
    setFilterRole(p.get("role") || "all");
    setQuery(p.get("q") || "");
    setSort(parseSort(p.get("sort")));
    setCursor({ id: p.get("p"), index: 0 });
  }, [jobId, flushUrl]);
  useEffect(() => {
    const path = window.location.pathname;
    const onHide = () => {
      if (document.visibilityState === "hidden") flushUrl();
    };
    // Capture: before a link's own click handler moves to another page.
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("a[href]")) flushUrl();
    };
    window.addEventListener("pagehide", flushUrl);
    document.addEventListener("visibilitychange", onHide);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pagehide", flushUrl);
      document.removeEventListener("visibilitychange", onHide);
      document.removeEventListener("click", onClick, true);
      // Still on this page (a hot reload, not a move to another page): write it.
      if (window.location.pathname === path) flushUrl();
      else {
        window.clearTimeout(urlTimer.current);
        pendingUrl.current = null;
      }
    };
  }, [flushUrl]);
  // Back and Forward between this page's own entries.
  useEffect(() => {
    const path = window.location.pathname;
    const onPop = () => {
      // A change still waiting belonged to the entry you just left; it stays
      // in `unwritten` for when you come back to it.
      window.clearTimeout(urlTimer.current);
      pendingUrl.current = null;
      if (window.location.pathname !== path) return;
      const entry: string | undefined = window.history.state?.[ENTRY_KEY];
      entryId.current = entry ?? newEntryId();
      // Back here within a moment of leaving it: the person you were on, not the
      // one its address still has.
      const missed = entry ? unwritten.get(entry) : undefined;
      if (missed) {
        pendingUrl.current = missed;
        flushUrl();
      }
      const p = new URLSearchParams(window.location.search);
      const view = parseView(p.get("view"));
      setViewMode(view);
      if (view === "slideshow") window.scrollTo(0, 0);
      setFilterStatus(p.get("status") || "all");
      setFilterRole(p.get("role") || "all");
      setQuery(p.get("q") || "");
      setSort(parseSort(p.get("sort")));
      // Back to Grid or Table keeps the person you last opened (and scrolls to
      // them); back into the slideshow opens whoever that entry had.
      const id = p.get("p");
      if (id && view === "slideshow") setCursor((c) => (c.id === id ? c : { id, index: 0 }));
      setSelected(new Set());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [flushUrl]);
  // Which person and view you were last on, and how far down Grid or Table.
  useEffect(() => {
    if (loadState !== "ready") return;
    // In Grid and Table too: a filter or search there can move you to someone
    // else, and a reload or Back to them keeps that person, not the last one you
    // opened in the slideshow.
    writeMemory(jobId, currentId ? { view: viewMode, viewed: currentId } : { view: viewMode });
  }, [loadState, viewMode, currentId, jobId]);
  const latestList = useRef({ view: viewMode, key: listKey, ready: false });
  useEffect(() => {
    latestList.current = { view: viewMode, key: listKey, ready: loadState === "ready" };
  });
  // A fresh copy of the applicants landing while you're in Grid or Table (someone
  // new applied, at the top): the card or row you're looking at stays where it is
  // on screen, instead of everything sliding down under you. The slideshow keeps
  // its person by id already. At the very top of the page nothing is held, so
  // whoever is new shows at the top instead of under the sticky header.
  const freshAnchor = useRef<{ id: string; top: number } | null>(null);
  useEffect(
    () =>
      store.onBeforeFresh(() => {
        freshAnchor.current = null;
        if (!mounted.current || latestList.current.view === "slideshow" || window.scrollY <= 0) return;
        for (const el of document.querySelectorAll<HTMLElement>("[data-card]")) {
          const r = el.getBoundingClientRect();
          if (r.bottom > 0 && r.height > 0) {
            freshAnchor.current = { id: el.dataset.card ?? "", top: r.top };
            return;
          }
        }
      }),
    [store]
  );
  useLayoutEffect(() => {
    const anchor = freshAnchor.current;
    freshAnchor.current = null;
    if (!anchor) return;
    const el = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(anchor.id)}"]`);
    if (!el) return;
    const moved = el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
  }, [submissions]);
  useEffect(() => {
    let timer: number | undefined;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const { view, key, ready } = latestList.current;
        if (ready && view !== "slideshow") writeMemory(jobId, { list: key, y: window.scrollY });
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, [jobId]);

  // Arriving at Grid or Table: back where you were in it (after a reload too).
  // From the slideshow, the person you were just looking at is put in view and
  // briefly outlined; later, if the person changes (a filter left them out),
  // the new one is put in view.
  const [flash, setFlash] = useState<{ id: string; phase: "on" | "fade" } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(
      () => setFlash(flash.phase === "on" ? { ...flash, phase: "fade" } : null),
      flash.phase === "on" ? 900 : 1000
    );
    return () => window.clearTimeout(timer);
  }, [flash]);
  const lastListView = useRef<ViewMode | null>(null);
  const scrolledFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (loadState !== "ready") return;
    const prev = lastListView.current;
    lastListView.current = viewMode;
    if (viewMode === "slideshow") {
      scrolledFor.current = null;
      return;
    }
    const card = currentId ? document.querySelector<HTMLElement>(`[data-card="${currentId}"]`) : null;
    const showCard = () => {
      if (!card) return;
      const r = card.getBoundingClientRect();
      if (r.top < chrome || r.bottom > window.innerHeight) card.scrollIntoView({ block: "center" });
    };
    const key = `${viewMode}:${currentId}`;
    if (prev !== viewMode) {
      scrolledFor.current = key;
      const fromSlideshow = prev === "slideshow" || (prev === null && backFromSlideshow.current);
      const linked = prev === null && fromLink.current;
      backFromSlideshow.current = false;
      fromLink.current = false;
      const memory = readMemory(jobId);
      const y = memory.list === listKey ? memory.y : undefined;
      if (y !== undefined) window.scrollTo(0, y);
      if (fromSlideshow || linked || y === undefined) showCard();
      holdScroll();
      if (fromSlideshow && card && currentId) {
        setFlash({ id: currentId, phase: "on" });
        card.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
      }
      return;
    }
    if (scrolledFor.current === key) return;
    scrolledFor.current = key;
    showCard();
  }, [loadState, viewMode, currentId, chrome, listKey, jobId]);

  // ---- Selection (Grid and Table) ---------------------------------------------
  const lastToggled = useRef<number | null>(null);
  const toggleSelect = (id: string, index: number, range: boolean) => {
    const from = lastToggled.current;
    lastToggled.current = index;
    setSelected((prev) => {
      const next = new Set(prev);
      const on = !prev.has(id);
      // Shift-click ticks (or unticks) everyone between the last box and this one.
      const ids =
        range && from !== null
          ? filtered.slice(Math.min(from, index), Math.max(from, index) + 1).map((s) => s.id)
          : [id];
      ids.forEach((x) => (on ? next.add(x) : next.delete(x)));
      return next;
    });
  };
  const selectAll = () => setSelected(new Set(filtered.map((s) => s.id)));
  const clearSelection = () => {
    setSelected(new Set());
    lastToggled.current = null;
  };
  const selectedPeople = useMemo(() => filtered.filter((s) => selected.has(s.id)), [filtered, selected]);

  // Status changes show straight away and roll back if the save fails. A change
  // made while an earlier one for the same person is still saving wins: only the
  // newest request's answer is acted on (store.statusSeq, so that holds for a
  // save from before you left and came back too).
  const [savingStatus, setSavingStatus] = useState<Set<string>>(() => new Set());
  // An Undo runs later, so it reads everyone as they are then (store.get()). Each
  // person has at most one status toast up: a newer change to them closes the
  // older toast, so an old Undo can never wipe out a later change.
  const statusToasts = useRef(new Map<string, number>());
  const closeStatusToast = (id: string) => {
    const earlier = statusToasts.current.get(id);
    if (earlier === undefined) return;
    toast.dismiss(earlier);
    statusToasts.current.delete(id);
  };
  const changeStatus = async (s: Submission, status: Status, { undoable = true } = {}) => {
    const prev = s.status;
    if (prev === status) return;
    const seq = (store.statusSeq.get(s.id) ?? 0) + 1;
    store.statusSeq.set(s.id, seq);
    const apply = (value: Status) =>
      setSubmissions((list) => list.map((x) => (x.id === s.id ? { ...x, status: value } : x)));
    apply(status);
    const done = store.edit([s.id]);
    setSavingStatus((set) => new Set(set).add(s.id));

    let ok = false;
    try {
      const res = await fetch("/api/admin/submissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id, status }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    done();
    if (store.statusSeq.get(s.id) !== seq) return; // a newer change took over
    setSavingStatus((set) => {
      const next = new Set(set);
      next.delete(s.id);
      return next;
    });

    const name = fullName(s);
    if (!ok) {
      apply(prev);
      toast(`Couldn't save ${name}'s status. Try again.`, {
        tone: "error",
        action: { label: "Retry", onClick: () => changeStatus({ ...s, status: prev }, status, { undoable }) },
      });
      return;
    }
    closeStatusToast(s.id);
    if (undoable) {
      const toastId = toast(statusMessage(name, status), {
        action: {
          label: "Undo",
          onClick: () => {
            if (statusToasts.current.get(s.id) === toastId) statusToasts.current.delete(s.id);
            // Only if they're still what this toast set.
            const now = store.get().submissions.find((x) => x.id === s.id);
            if (now && now.status === status) changeStatus(now, prev, { undoable: false });
          },
        },
      });
      statusToasts.current.set(s.id, toastId);
    }
  };

  // Right after the person on screen changes (Next, or the one you just
  // shortlisted left the filter and the next took their place), the status
  // buttons and S, B, R and N wait a moment, so a double tap or a quick second
  // press can't mark the next person too.
  const personShownAt = useRef(0);
  useLayoutEffect(() => {
    personShownAt.current = performance.now();
  }, [currentId]);
  const pressStatus = (s: Submission, status: Status) => {
    if (performance.now() - personShownAt.current < 400) return;
    changeStatus(s, status);
  };

  // Several people at once from the bulk bar: one request, all or nothing, with Undo.
  const [bulkSaving, setBulkSaving] = useState(false);
  const patchStatuses = async (ids: string[], status: Status) => {
    try {
      const res = await fetch("/api/admin/submissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, status }),
      });
      return res.ok;
    } catch {
      return false;
    }
  };
  const bulkSetStatus = async (people: Submission[], status: Status) => {
    const targets = people.filter((s) => s.status !== status);
    const label = STATUSES.find((st) => st.value === status)!.label.toLowerCase();
    if (targets.length === 0) {
      toast(people.length === 1 ? `Already ${label}` : `They're all ${label} already`);
      return;
    }
    const before = new Map(targets.map((s) => [s.id, s.status]));
    setSubmissions((list) => list.map((x) => (before.has(x.id) ? { ...x, status } : x)));
    const saved = store.edit([...before.keys()]);
    clearSelection();
    setBulkSaving(true);
    const ok = await patchStatuses([...before.keys()], status);
    saved();
    setBulkSaving(false);
    const n = targets.length;
    const who = `${n} ${n === 1 ? "person" : "people"}`;
    if (!ok) {
      setSubmissions((list) => list.map((x) => (before.has(x.id) ? { ...x, status: before.get(x.id)! } : x)));
      toast(`Couldn't update ${who}. Try again.`, {
        tone: "error",
        action: { label: "Retry", onClick: () => bulkSetStatus(targets, status) },
      });
      return;
    }
    const done =
      status === "shortlisted" ? `Shortlisted ${who}` : status === "booked" ? `Booked ${who}` : status === "rejected" ? `Rejected ${who}` : `Moved ${who} back to new`;
    before.forEach((_, id) => closeStatusToast(id));
    toast(done, { action: { label: "Undo", onClick: () => undoBulk(before, status) } });
  };
  // Puts back only the people still at what the bulk change set. Anyone changed
  // since keeps that later change.
  const undoBulk = async (all: Map<string, Status>, status: Status) => {
    const before = new Map(
      [...all].filter(([id]) => store.get().submissions.find((x) => x.id === id)?.status === status)
    );
    const changedSince = all.size - before.size;
    if (changedSince > 0) {
      toast(
        before.size === 0
          ? "Nothing to undo. They've all been changed since."
          : `Undone, except ${changedSince} ${changedSince === 1 ? "person" : "people"} changed since.`
      );
    }
    if (before.size === 0) return;
    setSubmissions((list) => list.map((x) => (before.has(x.id) ? { ...x, status: before.get(x.id)! } : x)));
    const done = store.edit([...before.keys()]);
    const groups = new Map<Status, string[]>();
    before.forEach((st, id) => groups.set(st, [...(groups.get(st) ?? []), id]));
    const results = await Promise.all([...groups].map(([st, ids]) => patchStatuses(ids, st)));
    done();
    if (results.every(Boolean)) return;
    // Put back what the server actually has.
    toast("Couldn't undo all of that. Reloading the list.", { tone: "error" });
    load();
  };

  // ---- Notes ------------------------------------------------------------
  // What the server has for each note (savedNotes), and whose notes are being
  // sent right now (notesSending), both in the store so a send from before you
  // left still counts when you come back. The notes box reads these when it
  // opens, so coming back to someone whose note didn't save shows "Not saved"
  // instead of looking fine.
  const saveNotes = useCallback(
    async (id: string, admin_notes: string, { keepalive = false }: { keepalive?: boolean } = {}) => {
      const seq = (store.notesSeq.get(id) ?? 0) + 1;
      store.notesSeq.set(id, seq);
      const done = store.edit([id]);
      setNotesSending((m) => ({ ...m, [id]: (m[id] ?? 0) + 1 }));
      let ok = false;
      try {
        const res = await fetch("/api/admin/submissions", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, admin_notes }),
          keepalive,
        });
        ok = res.ok;
      } catch {
        ok = false;
      }
      done();
      setNotesSending((m) => {
        const next = { ...m, [id]: (m[id] ?? 1) - 1 };
        if (next[id] <= 0) delete next[id];
        return next;
      });
      // Only the newest send for a person says what the server has.
      if (ok && store.notesSeq.get(id) === seq) setSavedNotes((m) => ({ ...m, [id]: admin_notes }));
      return ok;
    },
    [store, setNotesSending, setSavedNotes]
  );
  const setNotesLocally = (id: string, admin_notes: string) =>
    setSubmissions((prev) => prev.map((s) => (s.id === id ? { ...s, admin_notes } : s)));

  // Notes with changes the server doesn't have yet (store.unsavedNotes). While
  // there are any, leaving or reloading the page asks first, and a fresh copy
  // of the applicants keeps what you typed.
  const onNotesDirty = useCallback(
    (id: string, dirty: boolean) => {
      if (dirty) store.unsavedNotes.add(id);
      else store.unsavedNotes.delete(id);
    },
    [store]
  );
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (store.unsavedNotes.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [store]);
  const onNotesBackgroundFail = useCallback(
    (id: string, name: string, notes: string) => {
      const report = () =>
        toast(`Couldn't save the note for ${name}.`, {
          tone: "error",
          action: {
            label: "Retry",
            onClick: async () => {
              if (await saveNotes(id, notes)) {
                onNotesDirty(id, false);
                toast(`Saved the note for ${name}`);
              } else {
                report();
              }
            },
          },
        });
      report();
    },
    [saveNotes, onNotesDirty, toast]
  );

  const deleteSubmission = async (s: Submission) => {
    const ok = await confirm({
      title: "Delete this applicant?",
      body: `${fullName(s)} and their photos will be gone from this casting. This can't be undone.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const done = store.edit([s.id]);
    try {
      const res = await fetch(`/api/admin/submissions?id=${s.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      setSubmissions((prev) => prev.filter((x) => x.id !== s.id));
      toast(`Deleted ${fullName(s)}`);
    } catch {
      toast(`Couldn't delete ${fullName(s)}. Try again.`, { tone: "error" });
    } finally {
      done();
    }
  };

  // Closing or reopening applications: shows at once, Undo in the toast, rolls
  // back with a message if the save fails.
  const [savingJobStatus, setSavingJobStatus] = useState(false);
  // The toast's Undo runs later, so read the job as it is then, not as it was.
  const setJobStatus = async (status: "open" | "closed", { undoable = true } = {}) => {
    const job = store.get().job;
    if (!job || job.status === status) return;
    const prev = job.status;
    setJob((j) => (j ? { ...j, status } : j));
    const done = store.edit(["job"]);
    setSavingJobStatus(true);
    let ok = false;
    try {
      const res = await fetch("/api/admin/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id, status }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    done();
    setSavingJobStatus(false);
    if (!ok) {
      setJob((j) => (j ? { ...j, status: prev } : j));
      toast(status === "closed" ? "Couldn't close applications. Try again." : "Couldn't reopen applications. Try again.", {
        tone: "error",
      });
      return;
    }
    if (undoable) {
      toast(status === "closed" ? "Applications closed" : "Applications reopened", {
        action: { label: "Undo", onClick: () => setJobStatus(prev === "closed" ? "closed" : "open", { undoable: false }) },
      });
    }
  };

  const loadShareLinks = useCallback(async () => {
    const result = await store.loadLinks();
    if (result !== "stale" && mounted.current) setLinksState(result === "ok" ? "ready" : "error");
  }, [store]);

  // Opening the page: the links shown last time stay up if a fresh copy can't be had.
  useEffect(() => {
    store.loadLinks({ share: true }).then((result) => {
      if (result === "stale" || !mounted.current) return;
      if (result === "ok" || !store.get().linksLoaded) setLinksState(result === "ok" ? "ready" : "error");
    });
  }, [store]);

  // Optimistic: the strip responds at once; a failed save puts it back.
  const savePhotoOrder = async (s: Submission, next: string[], onFail?: () => void) => {
    const prev = s.display_photos;
    setSubmissions((list) => list.map((x) => (x.id === s.id ? { ...x, display_photos: next } : x)));
    const done = store.edit([s.id]);
    try {
      const res = await fetch("/api/admin/submissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id, display_photos: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      done();
    } catch {
      done();
      setSubmissions((list) => list.map((x) => (x.id === s.id ? { ...x, display_photos: prev } : x)));
      onFail?.();
      toast(`Couldn't save ${fullName(s)}'s photos. Try again.`, {
        tone: "error",
        action: { label: "Retry", onClick: () => savePhotoOrder({ ...s, display_photos: prev }, next) },
      });
    }
  };

  const movePhoto = (s: Submission, from: number, to: number) => {
    const list = [...shownPhotos(s)];
    if (to < 0 || to >= list.length || from === to) return;
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    // The photo you moved stays selected (and goes back with it if the save fails).
    setPhotoCursor({ id: s.id, index: to });
    savePhotoOrder(s, list, () => setPhotoCursor({ id: s.id, index: from }));
  };

  const hidePhoto = (s: Submission, url: string) => savePhotoOrder(s, shownPhotos(s).filter((p) => p !== url));

  const restorePhoto = (s: Submission, url: string) => savePhotoOrder(s, [...shownPhotos(s), url]);

  const restoreAllPhotos = (s: Submission) => savePhotoOrder(s, [...shownPhotos(s), ...hiddenPhotos(s)]);

  // XHR rather than fetch so we can show real upload progress.
  const uploadPhotos = (s: Submission, files: FileList) => {
    if (upload) {
      toast("Wait for the current upload to finish.");
      return;
    }
    const count = files.length;
    setUpload({ id: s.id, count, progress: 0 });
    setPhotoNote(null);
    const fd = new FormData();
    fd.append("submission_id", s.id);
    Array.from(files).forEach((f) => fd.append("photos", f));

    const done = store.edit([s.id]);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/submissions/photos");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpload({ id: s.id, count, progress: e.loaded / e.total });
    };
    xhr.onload = () => {
      done();
      setUpload(null);
      let data: { error?: string; failed?: { name: string; reason: string }[]; display_photos?: string[]; portfolio?: string[] } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const text = data.error || "Upload failed. Try again.";
        setPhotoNote({ id: s.id, text });
        toast(`Couldn't add photos for ${fullName(s)}`, { tone: "error" });
        return;
      }
      const added = count - (data.failed?.length ?? 0);
      if (data.failed?.length) {
        setPhotoNote({
          id: s.id,
          text: `${data.failed.length} file${data.failed.length === 1 ? "" : "s"} skipped: ${data.failed
            .map((f) => `${f.name} (${f.reason})`)
            .join(", ")}`,
        });
      }
      setSubmissions((prev) =>
        prev.map((x) =>
          x.id === s.id ? { ...x, display_photos: data.display_photos ?? x.display_photos, portfolio: data.portfolio ?? x.portfolio } : x
        )
      );
      if (added > 0) toast(`Added ${added} photo${added === 1 ? "" : "s"} for ${fullName(s)}`);
    };
    xhr.onerror = () => {
      done();
      setUpload(null);
      setPhotoNote({ id: s.id, text: "Couldn't upload. Check your connection and try again." });
    };
    xhr.send(fd);
  };

  // Photos around the person on screen, so the next face is ready when you get
  // there: theirs first, then the next person's first photo, then the first
  // photo of the two after that and of the one before, along with the rest of
  // this person's photos (the strip). Nothing new is fetched while an arrow key
  // is held down to skim (only the person you stop on matters), and anything
  // still downloading for people you've moved away from is dropped.
  const [skimming, setSkimming] = useState(false);
  const skimTimer = useRef<number | undefined>(undefined);
  const [mainShown, setMainShown] = useState<string | null>(null);
  const [nextReadyFor, setNextReadyFor] = useState<string | null>(null);
  const viewerPhoto = viewMode === "slideshow" ? currentPhotos[currentPhoto] : undefined;
  const nearbyKey = useMemo(() => {
    if (currentIndex < 0) return "";
    const first = (s: Submission | undefined) => (s ? shownPhotos(s)[0] : undefined);
    return [1, 2, 3, -1]
      .map((step) => first(filtered[currentIndex + step]))
      .filter((url): url is string => !!url)
      .join("\n");
  }, [filtered, currentIndex]);
  useEffect(() => {
    if (viewMode !== "slideshow" || skimming) {
      dropPhotosExcept(new Set(viewerPhoto ? [viewerPhoto] : []));
      return;
    }
    const nearby = nearbyKey ? nearbyKey.split("\n") : [];
    dropPhotosExcept(new Set([...(viewerPhoto ? [viewerPhoto] : []), ...nearby]));
    let live = true;
    let stripTimer: number | undefined;
    (viewerPhoto ? loadPhoto(viewerPhoto, "high") : Promise.resolve(true))
      .then(() => (live && nearby[0] ? loadPhoto(nearby[0], "high") : true))
      .then(() => {
        if (!live) return;
        nearby.slice(1).forEach((url) => loadPhoto(url, "low"));
        // The strip waits until you've stopped on someone for a moment, so
        // flicking through people only fetches faces.
        const wait = Math.max(0, 350 - (performance.now() - personShownAt.current));
        stripTimer = window.setTimeout(() => setNextReadyFor(currentId), wait);
      });
    return () => {
      live = false;
      window.clearTimeout(stripTimer);
    };
  }, [viewMode, skimming, viewerPhoto, nearbyKey, currentId]);
  useEffect(() => {
    const stop = (e: KeyboardEvent) => {
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "j", "k"].includes(e.key)) return;
      window.clearTimeout(skimTimer.current);
      setSkimming(false);
    };
    window.addEventListener("keyup", stop);
    window.addEventListener("blur", stop as unknown as EventListener);
    return () => {
      window.removeEventListener("keyup", stop);
      window.removeEventListener("blur", stop as unknown as EventListener);
      window.clearTimeout(skimTimer.current);
    };
  }, []);
  const skim = () => {
    setSkimming(true);
    window.clearTimeout(skimTimer.current);
    skimTimer.current = window.setTimeout(() => setSkimming(false), 250);
  };

  // Keyboard. Never while typing, with a modifier held (Cmd+S is "save", not
  // "shortlist") or with a dialog open. The list of keys is in ShortcutsSheet.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected.size > 0 && !document.querySelector('[aria-modal="true"], [role="menu"]')) {
        clearSelection();
        return;
      }
      if (shouldIgnoreHotkey(e)) return;
      if (e.key === "Escape" && viewMode === "slideshow" && selected.size === 0) {
        e.preventDefault();
        backToList();
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts(true);
        return;
      }
      if (viewMode !== "slideshow") return;

      if (e.shiftKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        // Shift + arrows: through this person's photos.
        e.preventDefault();
        if (!current || currentPhotos.length === 0) return;
        const step = e.key === "ArrowRight" ? 1 : -1;
        setPhotoCursor({ id: current.id, index: Math.max(0, Math.min(currentPhotos.length - 1, currentPhoto + step)) });
        if (current.self_tape_url) setMediaTab({ id: current.id, tab: "photos" });
        return;
      }
      if (e.shiftKey) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "ArrowRight" || key === "ArrowDown" || key === "j") {
        e.preventDefault();
        if (e.repeat) skim();
        goToIndex(currentIndex + 1);
      } else if (key === "ArrowLeft" || key === "ArrowUp" || key === "k") {
        e.preventDefault();
        if (e.repeat) skim();
        goToIndex(currentIndex - 1);
      } else if (key === "Home") {
        e.preventDefault();
        goToIndex(0);
      } else if (key === "End") {
        e.preventDefault();
        goToIndex(filtered.length - 1);
      } else if (current && !e.repeat) {
        const toggle = (status: Status) => pressStatus(current, current.status === status ? "new" : status);
        if (key === "s") toggle("shortlisted");
        else if (key === "b") toggle("booked");
        else if (key === "r") toggle("rejected");
        else if (key === "n") pressStatus(current, "new");
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  // Swipe support for mobile photo navigation
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const dx = e.changedTouches[0].clientX - touchStart.current.x;
    const dy = e.changedTouches[0].clientY - touchStart.current.y;
    // Only swipe if horizontal movement > vertical and > 50px. Past the last
    // photo it's the next person; before the first, the person before.
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
      if (dx < 0) {
        if (currentPhoto < currentPhotos.length - 1) setCurrentPhoto((p) => p + 1);
        else crossTo(currentIndex + 1, "first");
      } else if (dx > 0) {
        if (currentPhoto > 0) setCurrentPhoto((p) => p - 1);
        else crossTo(currentIndex - 1, "last");
      }
    }
    touchStart.current = null;
  };
  // Moved to another person from the photos (swipe or the arrow at the end),
  // onto their first photo going forward or their last going back, like one
  // long row of photos. Their name shows in the photo counter for a moment.
  const [crossedTo, setCrossedTo] = useState<string | null>(null);
  const crossTo = (index: number, edge: "first" | "last") => {
    const person = filtered[index];
    if (!person) return;
    goToIndex(index);
    setPhotoCursor({ id: person.id, index: edge === "first" ? 0 : Math.max(0, shownPhotos(person).length - 1) });
    setCrossedTo(person.id);
  };
  useEffect(() => {
    if (!crossedTo) return;
    const timer = window.setTimeout(() => setCrossedTo(null), 1600);
    return () => window.clearTimeout(timer);
  }, [crossedTo]);

  // Exports what you're looking at (filters, search and sort), or just the ticked people.
  const exportCSV = (people: Submission[] = filtered, { selection = false } = {}) => {
    if (people.length === 0) {
      toast("Nothing to export for this filter");
      return;
    }
    const csv = buildCsv(people, (id) => (picksBySubmission.get(id) ?? []).map((p) => p.client));
    // Name the file after the filters so several exports are easy to tell apart.
    const parts = [job?.slug || "applicants"];
    if (selection) parts.push("selected");
    else {
      if (filterRole !== "all") parts.push(slugPart(filterRole));
      if (filterStatus !== "all") parts.push(filterStatus);
      if (query.trim()) parts.push(slugPart(query.trim()));
    }
    parts.push(localDate());
    downloadCsv(`${parts.filter(Boolean).join("-")}.csv`, csv);
    toast(`Exported ${people.length} ${people.length === 1 ? "applicant" : "applicants"}`);
  };

  const clearFilters = () => {
    setFilterStatus("all");
    setFilterRole("all");
    setQuery("");
    keepPlace("all", "all", "");
  };
  const emptyFilterMessage = (() => {
    const status = STATUSES.find((st) => st.value === filterStatus)?.label.toLowerCase();
    const who =
      filterStatus === "picked" ? "applicants picked by a client" : status ? `${status} applicants` : "applicants";
    const q = query.trim();
    if (q) return `No ${who}${filterRole !== "all" ? ` for ${filterRole}` : ""} match “${q}”.`;
    return `No ${who}${filterRole !== "all" ? ` for ${filterRole}` : ""}.`;
  })();

  const openShare = () => {
    setShowShareModal(true);
    loadShareLinks();
  };
  // Search: in the top bar on desktop, above the filters on phones and tablets.
  const searchField = (className: string) => (
    <div className={`relative ${className}`}>
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={searchRef}
        type="search"
        value={query}
        onChange={(e) => changeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (query) changeQuery("");
            else e.currentTarget.blur();
          } else if (e.key === "Enter" && viewMode !== "slideshow" && filtered.length === 1) {
            openPerson(0);
          }
        }}
        placeholder="Search name or Instagram"
        aria-label="Search applicants"
        aria-keyshortcuts="/"
        autoComplete="off"
        spellCheck={false}
        className="field field-sm w-full pl-8 max-sm:h-10 max-sm:text-base lg:pr-8"
      />
      {!query && (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-1/2 hidden h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded border border-nice-border bg-neutral-50 px-1 font-sans text-xs text-neutral-500 lg:inline-flex"
        >
          /
        </kbd>
      )}
    </div>
  );

  const closedLabel = job?.status === "open" ? "Close applications" : "Reopen applications";
  const pageActions = (
    <>
      {isDesktop && searchField("w-64")}
      <button type="button" onClick={openShare} className="btn btn-secondary btn-sm">
        <ShareIcon />
        <span className={isDesktop ? "" : "max-[359px]:sr-only"}>{isDesktop ? "Share shortlist" : "Share"}</span>
      </button>
      {isDesktop && (
        <button type="button" onClick={() => exportCSV()} className="btn btn-secondary btn-sm">
          Export CSV
        </button>
      )}
      <MoreMenu
        label="More actions"
        items={[
          ...(isDesktop ? [] : [{ label: "Export CSV", onSelect: () => exportCSV() }]),
          ...(job
            ? [
                { label: closedLabel, onSelect: () => setJobStatus(job.status === "open" ? "closed" : "open") },
                { label: "View application form", onSelect: () => window.open(`/${job.slug}`, "_blank", "noopener") },
              ]
            : []),
          ...(isDesktop ? [{ label: "Keyboard shortcuts", hint: "?", onSelect: () => setShowShortcuts(true) }] : []),
        ]}
      />
    </>
  );

  if (loadState === "notfound") return <JobNotFound />;

  return (
    <div className="min-h-screen bg-white" style={{ ["--chrome" as string]: `${chrome}px` }}>
      <AdminHeader
        current="/admin"
        width="6xl"
        actions={isDesktop ? pageActions : undefined}
      />

      {/* The casting: where you are, its status, and how you're looking at it.
          Sticky under the admin header on desktop; scrolls away on phones. */}
      <div ref={jobBarRef} className="border-b border-nice-border bg-white lg:sticky lg:top-14 lg:z-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-6 py-3 lg:py-2.5">
          <div className="flex flex-wrap items-start gap-x-6 gap-y-3 lg:items-center">
            {/* Title block: never squeezed to nothing. Wraps to two lines on phones;
                one line on desktop, with the full title on hover. */}
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 lg:flex lg:h-8 lg:items-center lg:gap-3">
                  <div className="min-w-0 lg:flex lg:items-baseline lg:gap-1.5">
                    <nav aria-label="Breadcrumb" className="shrink-0 text-xs text-neutral-500 lg:text-sm">
                      <AdminLink href="/admin" onClick={backToCastings} className="hover:text-nice-black">
                        Castings
                      </AdminLink>
                      <span aria-hidden="true" className="mx-1.5 text-neutral-300">/</span>
                    </nav>
                    <h1
                      className="mt-0.5 text-lg font-semibold leading-snug text-nice-black line-clamp-2 lg:mt-0 lg:block lg:truncate lg:text-base"
                      title={job?.title}
                    >
                      {job?.title ?? <Skeleton className="mt-1 h-5 w-56 max-w-full lg:mt-0" />}
                    </h1>
                  </div>
                  <div className="mt-1.5 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500 lg:mt-0">
                    {job && (
                      <JobStatusMenu status={job.status} slug={job.slug} saving={savingJobStatus} onSetStatus={setJobStatus} />
                    )}
                    {loadState === "ready" || (loadState === "loading" && data.listCount !== null) ? (
                      <>
                        <span aria-live="polite">
                          {loadState !== "ready"
                            ? `${data.listCount} applicant${data.listCount === 1 ? "" : "s"}`
                            : filtered.length !== submissions.length
                              ? `Showing ${filtered.length} of ${submissions.length}`
                              : `${submissions.length} applicant${submissions.length === 1 ? "" : "s"}`}
                        </span>
                        {newSinceVisitCount > 0 && (
                          <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-nice-black" />
                            {newSinceVisitCount} since last visit
                          </span>
                        )}
                      </>
                    ) : loadState === "loading" ? (
                      <Skeleton className="h-4 w-24" />
                    ) : null}
                  </div>
                </div>
                {!isDesktop && <div className="flex shrink-0 items-center gap-2 pt-1">{pageActions}</div>}
              </div>
            </div>

            {/* Filters and view */}
            <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:flex-nowrap">
              {!isDesktop && searchField("w-full sm:w-56")}
              <select
                aria-label="Filter by status"
                value={filterStatus}
                onChange={(e) => changeFilterStatus(e.target.value)}
                className="field field-sm w-auto min-w-0 flex-1 max-sm:h-10 max-sm:text-base sm:flex-none"
              >
                <option value="all">All{loadState === "ready" ? ` (${roleFiltered.length})` : ""}</option>
                {STATUSES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                    {loadState === "ready" ? ` (${statusCounts[st.value]})` : ""}
                  </option>
                ))}
                {(pickedCount > 0 || filterStatus === "picked") && (
                  <option value="picked">Picked by client ({pickedCount})</option>
                )}
              </select>
              {availableRoles.length > 0 && (
                <select
                  aria-label="Filter by role"
                  value={filterRole}
                  onChange={(e) => changeFilterRole(e.target.value)}
                  className="field field-sm w-auto min-w-0 flex-1 max-sm:h-10 max-sm:text-base sm:flex-none"
                >
                  <option value="all">All roles</option>
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}
              {/* On phones the view switch gets its own row when there's a role filter too. */}
              <div
                className={`segmented ml-auto max-sm:h-10 ${
                  availableRoles.length > 0 ? "max-sm:ml-0 max-sm:w-full max-sm:*:flex-1 max-sm:*:justify-center" : ""
                }`}
                role="group"
                aria-label="View"
              >
                {(["slideshow", "grid", "table"] as ViewMode[]).map((mode) => (
                  <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => changeView(mode)}>
                    {mode === "slideshow" ? "Slideshow" : mode === "grid" ? "Grid" : "Table"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <main id="main">
      {loadState === "loading" ? (
        <JobViewSkeleton view={viewMode} />
      ) : loadState === "error" ? (
        <ErrorState title="Couldn't load the applicants." message="Check your connection and try again." onRetry={retryLoad} />
      ) : filtered.length === 0 ? (
        <div className="px-6 py-16 text-center">
          {submissions.length === 0 ? (
            <>
              <p className="text-sm text-neutral-600">No one has applied yet.</p>
              {job && (
                <a href={`/${job.slug}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm mt-4">
                  View application form
                </a>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-neutral-600">{emptyFilterMessage}</p>
              <button type="button" onClick={clearFilters} className="btn btn-secondary btn-sm mt-4">
                {query.trim() && filterStatus === "all" && filterRole === "all" ? "Clear search" : "Clear filters"}
              </button>
            </>
          )}
        </div>
      ) : viewMode === "slideshow" ? (
        /* ========== SLIDESHOW VIEW ========== */
        <div ref={slideshowRef} className="mx-auto max-w-6xl px-4 py-4 max-lg:pb-24 sm:px-6 sm:py-6">
          {/* Phones: who, then media, then details (with a bar at the bottom).
              Desktop: media on the left; who and details on the right. */}
          <div className="flex flex-col gap-4 lg:grid lg:h-[calc(100dvh-var(--chrome)-3rem)] lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-6 lg:gap-y-0">
            {/* Who: counter, name, status. */}
            <div className="lg:col-start-2 lg:row-start-1 lg:pb-4">
              <div className="flex items-center justify-between lg:mb-4">
                <span className="text-sm text-neutral-500 tabular-nums">
                  {currentIndex + 1} of {filtered.length}
                </span>
                <div className="hidden gap-1 lg:flex">
                  <button
                    type="button"
                    onClick={() => setShowShortcuts(true)}
                    aria-label="Keyboard shortcuts"
                    title="Keyboard shortcuts (?)"
                    className="btn btn-ghost btn-icon size-8 p-0 text-sm text-neutral-500"
                  >
                    ?
                  </button>
                  <button
                    type="button"
                    onClick={() => goToIndex(currentIndex - 1)}
                    disabled={currentIndex === 0}
                    aria-label="Previous person"
                    className="btn btn-secondary btn-icon size-8 p-0 disabled:opacity-30"
                  >
                    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToIndex(currentIndex + 1)}
                    disabled={currentIndex === filtered.length - 1}
                    aria-label="Next person"
                    className="btn btn-secondary btn-icon size-8 p-0 disabled:opacity-30"
                  >
                    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </div>
              {current && (
                <>
                  {/* On desktop the name and the line under it are one line each
                      (the full text on hover), so the buttons below them stay in
                      the same place from person to person. */}
                  <div className="flex items-center gap-2 max-lg:flex-wrap">
                    {isNewSinceVisit(current) && <NewDot />}
                    <h2 className="min-w-0 text-xl font-semibold lg:truncate" title={fullName(current)}>
                      {current.first_name} {current.last_name}
                    </h2>
                    <StatusBadge status={current.status} className="shrink-0" />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-sm text-neutral-500 max-lg:flex-wrap max-lg:empty:hidden lg:h-5">
                    {/* "@handle", the same as Grid and Table, whether they typed
                        @name, name or a whole instagram.com link. Anything that
                        isn't a handle is shown as typed, without a link. */}
                    {(() => {
                      const handle = instagramHandle(current.instagram);
                      if (handle) {
                        return (
                          <a
                            href={`https://instagram.com/${handle}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`@${handle}`}
                            className="min-w-0 hover:text-nice-black lg:truncate"
                          >
                            @{handle}
                          </a>
                        );
                      }
                      const raw = current.instagram?.trim();
                      return raw ? (
                        <p className="min-w-0 break-words lg:truncate" title={raw}>
                          {raw}
                        </p>
                      ) : null;
                    })()}
                    <PickBadge picks={picksBySubmission.get(current.id)} className="min-w-0 max-w-full shrink-0 lg:shrink" />
                  </div>
                </>
              )}
            </div>

            {/* Media: the self tape or the big photo, with the photo strip under it */}
            <div ref={setMediaEl} className="flex min-h-0 flex-col gap-3 lg:col-start-1 lg:row-span-2 lg:row-start-1">
              {current && (() => {
                const hidden = hiddenPhotos(current);
                const showVideo = !!current.self_tape_url && !(mediaTab?.id === current.id && mediaTab.tab === "photos");
                const isRegistration = job?.type === "registration";
                const selectPhoto = (i: number) => {
                  setCurrentPhoto(i);
                  if (current.self_tape_url) setMediaTab({ id: current.id, tab: "photos" });
                };
                return (
                  <>
                    {current.self_tape_url && (
                      <div className="segmented h-8 self-start" role="group" aria-label="Show">
                        <button
                          type="button"
                          aria-pressed={showVideo}
                          onClick={() => setMediaTab({ id: current.id, tab: "video" })}
                        >
                          Self tape
                        </button>
                        <button
                          type="button"
                          aria-pressed={!showVideo}
                          onClick={() => setMediaTab({ id: current.id, tab: "photos" })}
                        >
                          Photos ({currentPhotos.length})
                        </button>
                      </div>
                    )}
                    {showVideo ? (
                      <SelfTape
                        key={`tape-${current.id}`}
                        url={current.self_tape_url}
                        shape={tapeShapes[current.id]}
                        onShapeChange={(shape) => setTapeShapes((m) => ({ ...m, [current.id]: shape }))}
                      />
                    ) : (
                      <PhotoViewer
                        name={fullName(current)}
                        photos={currentPhotos}
                        index={currentPhoto}
                        onIndex={setCurrentPhoto}
                        hiddenCount={hidden.length}
                        onRestoreAll={() => restoreAllPhotos(current)}
                        onTouchStart={handleTouchStart}
                        onTouchEnd={handleTouchEnd}
                        paused={skimming}
                        onShown={setMainShown}
                        onPrevPerson={currentIndex > 0 ? () => crossTo(currentIndex - 1, "last") : undefined}
                        onNextPerson={currentIndex < filtered.length - 1 ? () => crossTo(currentIndex + 1, "first") : undefined}
                        announce={crossedTo === current.id}
                      />
                    )}
                    <PhotoStrip
                      key={`strip-${current.id}`}
                      photos={currentPhotos}
                      hidden={hidden}
                      index={currentPhoto}
                      isRegistration={isRegistration}
                      onSelect={selectPhoto}
                      onMove={(from, to) => movePhoto(current, from, to)}
                      onHide={(url) => hidePhoto(current, url)}
                      onRestore={(url) => restorePhoto(current, url)}
                      hiddenOpen={hiddenOpenFor === current.id}
                      onToggleHidden={() => setHiddenOpenFor((v) => (v === current.id ? null : current.id))}
                      onAdd={(files) => uploadPhotos(current, files)}
                      upload={upload?.id === current.id ? upload : null}
                      error={photoNote?.id === current.id ? photoNote.text : ""}
                      loadThumbs={
                        !skimming &&
                        (showVideo || (nextReadyFor === current.id && !!mainShown && currentPhotos.includes(mainShown)))
                      }
                    />
                  </>
                );
              })()}
            </div>

            {/* Details panel. On desktop it scrolls on its own, with a thin
                scrollbar and a fade at the bottom so it's clear there's more.
                `relative` keeps its screen-reader-only text (absolutely
                positioned) inside its own scroll box: without it that text
                lands far below the screen and the whole page grows a scroll. */}
            <div
              ref={panelRef}
              className="relative flex min-h-0 flex-col pb-8 lg:col-start-2 lg:row-start-2 lg:overflow-y-auto lg:pb-0 lg:pr-1 lg:[scrollbar-width:thin]"
            >
              {current && (
                <>
                  {/* Status first, then Notes, so both stay put from person to
                      person; anything some people have and others don't comes
                      after them. On phones Shortlist lives in the bar at the bottom. */}
                  <div>
                    <div className="max-lg:hidden">
                      <ShortlistButton
                        status={current.status}
                        saving={savingStatus.has(current.id)}
                        onChange={(next) => pressStatus(current, next)}
                      />
                    </div>
                    <BookRejectButtons status={current.status} onChange={(next) => pressStatus(current, next)} />
                  </div>

                  {/* Notes sit right under the decision: they're used on almost everyone. */}
                  <div className="mt-5">
                    <NotesField
                      key={`notes-${current.id}`}
                      id={current.id}
                      name={fullName(current)}
                      value={current.admin_notes ?? ""}
                      savedValue={savedNotes[current.id] ?? current.admin_notes ?? ""}
                      sending={!!notesSending[current.id]}
                      onChange={(text) => setNotesLocally(current.id, text)}
                      save={saveNotes}
                      onDirtyChange={onNotesDirty}
                      onBackgroundFail={onNotesBackgroundFail}
                    />
                  </div>

                  {(() => {
                    const role = parseRoleFromNotes(current.admin_notes);
                    if (!role) return null;
                    const theme = roleTheme(role);
                    return (
                      <div className={`mt-4 rounded-xl px-4 py-3 ${theme.bg}`}>
                        <div className="flex items-center gap-2">
                          <span aria-hidden="true" className={`size-2 rounded-full ${theme.dot}`} />
                          <span className={`text-xs font-medium ${theme.text} opacity-70`}>Casting for</span>
                        </div>
                        <p className={`mt-0.5 text-lg font-semibold ${theme.text}`}>{role}</p>
                      </div>
                    );
                  })()}
                  <PickNotes picks={picksBySubmission.get(current.id)} />
                  {job?.type === "registration" && current.registration_data && (
                    <RegistrationSummary s={current} />
                  )}

                  <div className="mt-4">
                    <SubmissionDetails key={`details-${current.id}`} s={current} />
                  </div>

                  <div className="mt-6 border-t border-nice-border pt-4">
                    <button
                      type="button"
                      onClick={() => deleteSubmission(current)}
                      className="btn btn-ghost btn-sm w-full text-neutral-500 hover:bg-red-50 hover:text-red-600"
                    >
                      Delete applicant
                    </button>
                    <p className="mt-3 hidden text-center text-xs text-neutral-500 lg:block">
                      <button
                        type="button"
                        onClick={() => setShowShortcuts(true)}
                        className="underline decoration-neutral-300 underline-offset-2 hover:text-nice-black hover:decoration-nice-black"
                      >
                        Keyboard shortcuts
                      </button>
                    </p>
                  </div>
                  {/* The fade: stuck to the bottom while there's more below, and
                      after the last line once you reach the end, so it never
                      greys out the shortcuts link. */}
                  <div aria-hidden="true" className="pointer-events-none sticky bottom-0 hidden h-8 shrink-0 bg-gradient-to-t from-white lg:block" />
                </>
              )}
            </div>
          </div>
          {!isDesktop && current && (
            <PhoneReviewBar
              status={current.status}
              saving={savingStatus.has(current.id)}
              hasPrev={currentIndex > 0}
              hasNext={currentIndex < filtered.length - 1}
              onPrev={() => goToIndex(currentIndex - 1)}
              onNext={() => goToIndex(currentIndex + 1)}
              onStatus={(next) => pressStatus(current, next)}
              onBack={backToList}
              backTo={listView}
              media={mediaEl}
            />
          )}
        </div>
      ) : (
        <div className={`mx-auto max-w-6xl px-5 py-6 sm:px-6 ${selectedPeople.length > 0 ? "pb-28" : ""}`}>
          {viewMode === "grid" ? (
            <ApplicantGrid
              list={filtered}
              selected={selected}
              onToggle={toggleSelect}
              onOpen={openPerson}
              isNew={isNewSinceVisit}
              picksFor={picksFor}
              flash={flash}
            />
          ) : (
            <ApplicantTable
              list={filtered}
              selected={selected}
              onToggle={toggleSelect}
              onToggleAll={() => (filtered.every((s) => selected.has(s.id)) ? clearSelection() : selectAll())}
              onOpen={openPerson}
              isNew={isNewSinceVisit}
              picksFor={picksFor}
              sort={sort}
              onSort={changeSort}
              flash={flash}
            />
          )}
          {selectedPeople.length > 0 && (
            <BulkBar
              count={selectedPeople.length}
              total={filtered.length}
              busy={bulkSaving}
              onSelectAll={selectAll}
              onClear={clearSelection}
              onStatus={(status) => bulkSetStatus(selectedPeople, status)}
              onExport={() => exportCSV(selectedPeople, { selection: true })}
            />
          )}
        </div>
      )}
      </main>

      <ShortcutsSheet open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <ShareModal
        open={showShareModal}
        onClose={() => setShowShareModal(false)}
        jobId={jobId}
        links={shareLinks}
        linksState={linksState}
        onReload={loadShareLinks}
        onLinkCount={onLinkIds.size}
        nameOf={nameOf}
      />
    </div>
  );
}
