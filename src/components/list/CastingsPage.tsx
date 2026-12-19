"use client";

import { useState, useEffect, useCallback, useLayoutEffect, useRef } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm, useToast } from "@/components/ui/UIProvider";
import { afterOverlaysClosed } from "@/components/ui/overlayHistory";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { CastingCard } from "./CastingCard";
import { ListMenu } from "./ListMenu";
import { LoginForm } from "./LoginForm";
import { DeleteCastingModal } from "./DeleteCastingModal";
import { EditCastingModal, NewCastingModal, draftFrom, emptyDraft, isDraftDirty, type CastingDraft } from "./CastingFormModal";
import { publicLink, submissionCount, type ListJob, type ShowKey, type SortKey } from "./types";

type Job = ListJob;

/**
 * What the page is showing. Only a 401 from the server ever shows the sign-in.
 * "checking": the server didn't see the admin cookie. It is SameSite=Strict, so it
 * isn't sent when you arrive from a link in an email or Slack, but this page's own
 * requests do carry it. One quick check (no database work) decides between the
 * list and the sign-in.
 */
type Phase = "checking" | "signed-out" | "loading" | "error" | "ready";

/*
 * The last list we loaded. Coming back from a casting shows it straight away while a
 * fresh copy loads, instead of a skeleton. Kept for this tab too, for when the page
 * itself reloads (a reload, or Back after reloading a casting).
 */
let cachedJobs: Job[] | null = null;
const JOBS_KEY = "np_castings_jobs";

function cacheJobs(jobs: Job[] | null) {
  cachedJobs = jobs;
  try {
    if (jobs) sessionStorage.setItem(JOBS_KEY, JSON.stringify(jobs));
    else sessionStorage.removeItem(JOBS_KEY);
  } catch {
    /* full or private mode: the next visit loads it */
  }
}

function savedJobs(): Job[] | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(JOBS_KEY) ?? "null");
    return Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

class SignedOutError extends Error {}

/** True if the admin cookie is good, false if not; throws if the check couldn't be made. */
async function checkSignedIn(): Promise<boolean> {
  const res = await fetch("/api/admin", { cache: "no-store" });
  if (!res.ok) throw new Error(`GET /api/admin ${res.status}`);
  const data = await res.json();
  return data?.signedIn === true;
}

function fetchJobList(): Promise<Job[]> {
  return fetch("/api/admin/jobs?stats=1", { cache: "no-store" }).then((res) => {
    if (res.status === 401) throw new SignedOutError();
    if (!res.ok) throw new Error(`GET /api/admin/jobs ${res.status}`);
    return res.json();
  });
}

/* ------------------------------------------------------------------ */
/* What the list shows, kept in the address                            */
/* ------------------------------------------------------------------ */

/* Where these used to be kept for good (localStorage) or per tab. Cleared on load. */
const OLD_KEYS = { local: ["np_castings_sort", "np_castings_show"], session: ["np_castings_query"] };
/** The last view in this tab (show, sort, search), for when /admin opens with a clean address. */
const VIEW_KEY = "np_castings_view";
/**
 * Where the list was scrolled to in this tab: for each list entry in its history (Back,
 * Forward or a reload onto it), and the last place it was left, with its view (a new visit
 * in that same view).
 */
const SCROLL_KEY = "np_castings_scroll";
/** Search typed just before the list was left (Back straight away, a reload), before the address caught up. */
const PENDING_KEY = "np_castings_pending";

type Scrolls = { last?: { view: string; y: number }; entries?: Record<string, number> };

function readScrolls(): Scrolls {
  try {
    const saved = JSON.parse(readStored<string>("session", SCROLL_KEY, null, "null"));
    if (!saved || typeof saved !== "object") return {};
    // The earlier shape: one place for the whole tab.
    if (typeof saved.y === "number") return { last: { view: String(saved.view ?? ""), y: saved.y } };
    return saved;
  } catch {
    return {};
  }
}

/** Where to put the list: where this entry was left, or for a new visit where the list was last left in this view. */
function readScroll(view: string, entry: string | null): number {
  const saved = readScrolls();
  const own = entry ? saved.entries?.[entry] : undefined;
  if (typeof own === "number") return own;
  return saved.last && saved.last.view === view && typeof saved.last.y === "number" ? saved.last.y : 0;
}

function writeScroll(view: string, entry: string | null, y: number) {
  const saved = readScrolls();
  saved.last = { view, y };
  if (entry) {
    const entries = { ...saved.entries };
    delete entries[entry];
    entries[entry] = y;
    // The most recent 30 are plenty.
    const keys = Object.keys(entries);
    for (const k of keys.slice(0, Math.max(0, keys.length - 30))) delete entries[k];
    saved.entries = entries;
  }
  writeStored("session", SCROLL_KEY, JSON.stringify(saved));
}

function readPending(): { entry: string; view: string } | null {
  try {
    const p = JSON.parse(readStored<string>("session", PENDING_KEY, null, "null"));
    return p && typeof p.entry === "string" && typeof p.view === "string" ? p : null;
  } catch {
    return null;
  }
}
const SORTS: SortKey[] = ["newest", "oldest", "title", "submissions"];
const SORT_LABELS: Record<SortKey, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  title: "A–Z",
  submissions: "Most submissions",
};
const SHOWS: ShowKey[] = ["all", "open", "closed", "registrations"];

type View = { show: ShowKey; sort: SortKey; q: string };
const VIEW_PARAMS = ["show", "sort", "q"] as const;

function viewFrom(params: URLSearchParams): View {
  const show = params.get("show") as ShowKey | null;
  const sort = params.get("sort") as SortKey | null;
  return {
    show: show && SHOWS.includes(show) ? show : "all",
    sort: sort && SORTS.includes(sort) ? sort : "newest",
    q: params.get("q") ?? "",
  };
}

/** "show=open&sort=title&q=swim", leaving out whatever is the default. */
function viewQuery(v: View) {
  const params = new URLSearchParams();
  if (v.show !== "all") params.set("show", v.show);
  if (v.sort !== "newest") params.set("sort", v.sort);
  if (v.q) params.set("q", v.q);
  return params.toString();
}

/**
 * Put on a list entry's own history state once its address holds its view: an id for the
 * entry. A clean /admin there (Back, Forward or a reload onto it) then means the view it was
 * left on, all castings newest first, not the last view used in this tab. Its scroll, and a
 * search typed just before leaving it, are kept under the id.
 */
const VIEW_MARK = "npCastingsView";

/** This list entry's id, once it has one. */
function entryMark(): string | null {
  if (typeof window === "undefined") return null;
  const mark = window.history.state?.[VIEW_MARK];
  return typeof mark === "string" ? mark : null;
}

function newMark() {
  return `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The view to open with: the address's (?show=open&sort=title&q=swim, so Back, a reload
 * and a shared link all keep it), or with a clean /admin opened fresh the last one used in this tab.
 * Coming back to an entry left straight after typing a search: that search too.
 */
function initialView(): View {
  if (typeof window === "undefined") return viewFrom(new URLSearchParams());
  const params = new URLSearchParams(window.location.search);
  if (VIEW_PARAMS.some((k) => params.has(k)) || window.history.state?.[VIEW_MARK]) {
    const pending = readPending();
    const mark = entryMark();
    if (pending && mark && pending.entry === mark) return viewFrom(new URLSearchParams(pending.view));
    return viewFrom(params);
  }
  return viewFrom(new URLSearchParams(readStored<string>("session", VIEW_KEY, null, "")));
}

function readStored<T extends string>(storage: "local" | "session", key: string, allowed: readonly T[] | null, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const v = (storage === "local" ? localStorage : sessionStorage).getItem(key);
    if (v === null) return fallback;
    return !allowed || (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(storage: "local" | "session", key: string, value: string | null) {
  try {
    const s = storage === "local" ? localStorage : sessionStorage;
    if (value === null || value === "") s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    /* private mode: nothing to remember */
  }
}

const SEEN_PREFIX = "np_seen_job_";
const SEEN_BASELINE_KEY = "np_seen_baseline";
/** The start time for this visit when the browser can't store one. */
let sessionBaseline: string | null = null;

/**
 * When this browser started keeping track. Set the first time the list loads here:
 * now, or when a casting was first opened here if that came first (from a link).
 * Without it, a new browser or phone would mark every casting with submissions New.
 */
function seenBaseline(): string {
  try {
    const stored = localStorage.getItem(SEEN_BASELINE_KEY);
    if (stored && !Number.isNaN(Date.parse(stored))) return stored;
    let start = new Date().toISOString();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const at = key?.startsWith(SEEN_PREFIX) ? localStorage.getItem(key) : null;
      if (at && Date.parse(at) < Date.parse(start)) start = at;
    }
    localStorage.setItem(SEEN_BASELINE_KEY, start);
    return start;
  } catch {
    sessionBaseline ??= new Date().toISOString();
    return sessionBaseline;
  }
}

/**
 * When each casting was last seen: when it was last opened here (written by the
 * casting page), or else when this browser started keeping track.
 */
function readSeen(jobs: Job[] | null): Record<string, string | null> {
  const seen: Record<string, string | null> = {};
  if (typeof window === "undefined" || !jobs) return seen;
  const baseline = seenBaseline();
  for (const j of jobs) {
    try {
      seen[j.id] = localStorage.getItem(`${SEEN_PREFIX}${j.id}`) ?? baseline;
    } catch {
      seen[j.id] = baseline;
    }
  }
  return seen;
}

function hasNew(job: Job, seenAt: string | null | undefined) {
  if (job.type === "registration" || !job.latest_submission_at) return false;
  return !seenAt || Date.parse(job.latest_submission_at) > Date.parse(seenAt);
}

/** Copies text, falling back to the old way for browsers that block the clipboard API. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The old way selects a hidden textarea, which takes focus. Hand it back after, so
    // the "Copy the link" dialog (if this fails too) returns focus to the button pressed.
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    if (before?.isConnected) before.focus({ preventScroll: true });
    return ok;
  }
}

/**
 * The castings list (/admin). `signedIn` comes from the server, which checked the
 * admin cookie, so a signed-in admin never sees the password form flash up.
 * `next` is where to go after signing in (already checked to be an /admin/ page).
 */
export function CastingsPage({ signedIn, next }: { signedIn: boolean; next: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [phase, setPhase] = useState<Phase>(() => (!signedIn ? "checking" : cachedJobs ? "ready" : "loading"));
  const [jobs, setJobs] = useState<Job[]>(() => (signedIn && cachedJobs) || []);
  const [seen, setSeen] = useState(() => readSeen(cachedJobs));
  const [initial] = useState(initialView);
  const [sortBy, setSortBy] = useState<SortKey>(initial.sort);
  const [show, setShow] = useState<ShowKey>(initial.show);
  const [query, setQuery] = useState(initial.q);
  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState<CastingDraft>(emptyDraft);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [deletingJob, setDeletingJob] = useState<Job | null>(null);
  const [linkFor, setLinkFor] = useState<Job | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** After a delete: the casting to move keyboard focus to ("" for the page title). */
  const focusAfterDelete = useRef<string | null>(null);
  const showScrollerRef = useRef<HTMLDivElement>(null);
  const restoredScroll = useRef(false);
  const view = useRef<View>(initial);
  /** Typing in the search box: the address catches up once you pause (or leave the box). */
  const typed = useRef(false);
  const addressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The view has changed and the address hasn't caught up yet. */
  const behind = useRef(false);
  /** This list entry's id (see VIEW_MARK). */
  const entry = useRef<string | null>(null);

  /** Load (or reload) the list. Keeps showing the current list if a reload fails. */
  const fetchJobs = useCallback(() => {
    return fetchJobList()
      .then((data) => {
        cacheJobs(data);
        setJobs(data);
        setSeen(readSeen(data));
        setPhase("ready");
      })
      .catch((err) => {
        if (err instanceof SignedOutError) {
          cacheJobs(null);
          setPhase("signed-out");
          return;
        }
        console.warn("Couldn't load castings:", err);
        setPhase((p) => (p === "ready" ? p : "error"));
      });
  }, []);

  // A fresh page load (the server can't know this tab's last list): show the last list
  // before the first paint after loading, while the fetch below refreshes it.
  useLayoutEffect(() => {
    if (!signedIn || cachedJobs) return;
    const saved = savedJobs();
    if (!saved) return;
    cachedJobs = saved;
    setJobs(saved);
    setSeen(readSeen(saved));
    setPhase("ready");
  }, [signedIn]);

  useEffect(() => {
    if (signedIn) {
      fetchJobs();
      return;
    }
    // The server didn't see the cookie: check quickly, then show the list (or go
    // straight to `next`), or the sign-in.
    let cancelled = false;
    checkSignedIn()
      .then((ok) => {
        if (cancelled) return;
        if (!ok) {
          cacheJobs(null);
          setPhase("signed-out");
        } else if (next) router.replace(next);
        else {
          setPhase("loading");
          fetchJobs();
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("Couldn't check sign-in:", err);
        // Let the list load decide (it shows the sign-in on a 401, or Try again).
        setPhase("loading");
        fetchJobs();
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, next, router, fetchJobs]);

  // Coming back to the list (Back, Forward, a reload, the Castings tab): put it where you
  // left it, whatever the browser's own scroll restoring is set to. Then keep track of
  // where that is, only while the address is the list's: once it has moved on, scrolling
  // is the next page's (or the browser restoring it), not the list's.
  const listShown = phase === "ready";
  useLayoutEffect(() => {
    if (!listShown) return;
    if (!restoredScroll.current) {
      restoredScroll.current = true;
      const y = readScroll(viewQuery(view.current), entryMark());
      if (y > 0) {
        window.scrollTo(0, y);
        // A page Next has just opened gets scrolled to the top after this: put it back again.
        requestAnimationFrame(() => {
          if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
        });
      }
    }
    let at: { y: number; view: string; entry: string | null } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      if (at) writeScroll(at.view, at.entry, at.y);
      at = null;
    };
    const onScroll = () => {
      if (window.location.pathname !== "/admin") return;
      // Which entry it is now, while it's still the one showing.
      at = { y: Math.round(window.scrollY), view: viewQuery(view.current), entry: entryMark() };
      clearTimeout(timer);
      timer = setTimeout(save, 200);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [listShown]);

  // The view goes in the address (replaced, never a new entry, so one Back still leaves
  // the list) and is remembered for this tab. Not while signed out or still loading.
  const syncAddress = useCallback(() => {
    clearTimeout(addressTimer.current);
    addressTimer.current = undefined;
    // After any dialog that is closing has stepped off its history entry.
    afterOverlaysClosed(() => {
      if (window.location.pathname !== "/admin") return;
      const params = new URLSearchParams(window.location.search);
      for (const k of VIEW_PARAMS) params.delete(k);
      for (const [k, v] of new URLSearchParams(viewQuery(view.current))) params.set(k, v);
      const search = params.toString();
      const url = `/admin${search ? `?${search}` : ""}${window.location.hash}`;
      const here = window.location.pathname + window.location.search + window.location.hash;
      const had = entryMark();
      const mark = had ?? newMark();
      entry.current = mark;
      if (url !== here || !had) {
        try {
          // The entry's own state, whole: an open dialog's mark stays (so closing it keeps this
          // address), and Next's router isn't told. Telling it would cancel a page change already
          // under way (a casting clicked just as the address catches up after typing).
          window.history.replaceState({ ...window.history.state, [VIEW_MARK]: mark }, "", url);
        } catch {
          /* Safari refuses a burst of history calls; the next change catches up. */
          return;
        }
      }
      behind.current = false;
      if (readPending()?.entry === mark) writeStored("session", PENDING_KEY, null);
    });
  }, []);
  useLayoutEffect(() => {
    view.current = { show, sort: sortBy, q: query };
  }, [show, sortBy, query]);
  useEffect(() => {
    writeStored("session", VIEW_KEY, viewQuery(view.current) || null);
    if (phase !== "ready") return;
    clearTimeout(addressTimer.current);
    behind.current = true;
    if (typed.current) addressTimer.current = setTimeout(syncAddress, 400);
    else syncAddress();
    typed.current = false;
  }, [show, sortBy, query, phase, syncAddress]);
  // Left before the address caught up (Back straight after typing, a reload): keep the view
  // for this entry, so coming back to it shows what you'd typed.
  useEffect(() => {
    const keep = () => {
      if (behind.current && entry.current) {
        writeStored("session", PENDING_KEY, JSON.stringify({ entry: entry.current, view: viewQuery(view.current) }));
      }
    };
    window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener("pagehide", keep);
      keep();
      clearTimeout(addressTimer.current);
    };
  }, []);
  // Back or Forward to another /admin address (same page): show what it holds.
  useEffect(() => {
    function onPop() {
      if (window.location.pathname !== "/admin") return;
      const params = new URLSearchParams(window.location.search);
      if (!VIEW_PARAMS.some((k) => params.has(k))) return;
      const v = viewFrom(params);
      setShow(v.show);
      setSortBy(v.sort);
      setQuery(v.q);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // The old way of remembering these (for good, in this browser) is gone.
  useEffect(() => {
    for (const k of OLD_KEYS.local) writeStored("local", k, null);
    for (const k of OLD_KEYS.session) writeStored("session", k, null);
  }, []);

  // A casting just deleted: focus was on its dialog and its ⋮, both gone now, so move
  // it to the casting that took its place (or the one before, or the page title).
  useEffect(() => {
    const target = focusAfterDelete.current;
    if (target === null) return;
    focusAfterDelete.current = null;
    const el = target ? document.querySelector<HTMLElement>(`#casting-${CSS.escape(target)} h2 a`) : headingRef.current;
    el?.focus({ preventScroll: true });
  });

  // A casting just created: bring it into view.
  useEffect(() => {
    if (!highlightId) return;
    document.getElementById(`casting-${highlightId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlightId]);

  // When the Show filter is wider than a small phone, keep the chosen one in view.
  const showToolbar = phase === "ready" && jobs.length > 1;
  useEffect(() => {
    const scroller = showScrollerRef.current;
    const chosen = scroller?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!scroller || !chosen || scroller.scrollWidth <= scroller.clientWidth) return;
    const box = scroller.getBoundingClientRect();
    const btn = chosen.getBoundingClientRect();
    const pad = 24;
    if (btn.left < box.left + pad) scroller.scrollLeft -= box.left + pad - btn.left;
    else if (btn.right > box.right - pad) scroller.scrollLeft += btn.right - (box.right - pad);
  }, [show, showToolbar]);

  const openNew = useCallback(() => setNewOpen(true), []);

  // N: new casting. /: search.
  useEffect(() => {
    if (phase !== "ready") return;
    function onKeyDown(e: KeyboardEvent) {
      if (shouldIgnoreHotkey(e)) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        openNew();
      } else if (e.key === "/" && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, openNew]);

  const retry = () => {
    setPhase("loading");
    fetchJobs();
  };

  const handleSignedIn = () => {
    if (next) {
      router.replace(next);
      return;
    }
    setPhase("loading");
    fetchJobs();
  };

  const signOut = () => {
    cacheJobs(null);
    setPhase("signed-out");
  };

  /** Change jobs in the list (and the cache used when coming back). */
  const updateJobs = (fn: (prev: Job[]) => Job[]) => {
    setJobs((prev) => {
      const nextJobs = fn(prev);
      cacheJobs(nextJobs);
      return nextJobs;
    });
  };

  /**
   * Open/close or public/private: changes straight away, says so with an Undo,
   * and puts it back with a message if the save fails. A newer message about the
   * same setting on the same casting replaces the one showing, so only the latest
   * Undo is ever offered.
   */
  async function changeJob(job: Job, changes: Partial<Pick<Job, "status" | "visibility">>, message: string, undo?: () => void) {
    const key = `${Object.keys(changes).join("+")}:${job.id}`;
    const before: Partial<Job> = {};
    for (const k of Object.keys(changes) as (keyof typeof changes)[]) before[k] = job[k];
    updateJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, ...changes } : j)));
    try {
      const res = await fetch("/api/admin/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id, ...changes }),
      });
      if (res.status === 401) return signOut();
      if (!res.ok) throw new Error(`PATCH ${res.status}`);
      toast(message, { key, ...(undo && { action: { label: "Undo", onClick: undo } }) });
    } catch (err) {
      console.warn("Couldn't update casting:", err);
      updateJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, ...before } : j)));
      toast(`Couldn't update “${job.title}”. Try again.`, { tone: "error", key });
    }
  }

  function setStatus(job: Job, status: "open" | "closed") {
    const back = job.status === "closed" ? "closed" : "open";
    if (status === back) return;
    changeJob(
      job,
      { status },
      status === "closed" ? `Closed “${job.title}”.` : `Opened “${job.title}”.`,
      () => changeJob({ ...job, status }, { status: back }, back === "open" ? `Reopened “${job.title}”.` : `Closed “${job.title}” again.`),
    );
  }

  function setVisibility(job: Job, visibility: "public" | "private") {
    const back = job.visibility === "private" ? "private" : "public";
    if (visibility === back) return;
    changeJob(
      job,
      { visibility },
      visibility === "private" ? `“${job.title}” is private.` : `“${job.title}” is public.`,
      () => changeJob({ ...job, visibility }, { visibility: back }, `“${job.title}” is ${back} again.`),
    );
  }

  async function copyLink(job: Job, from: "button" | "menu") {
    const ok = await copyText(publicLink(job));
    if (!ok) {
      setLinkFor(job);
      return;
    }
    if (from === "button") {
      setCopiedId(job.id);
      setTimeout(() => setCopiedId((id) => (id === job.id ? null : id)), 2000);
    } else {
      toast("Link copied");
    }
  }

  async function duplicate(job: Job) {
    if (
      isDraftDirty(draft) &&
      !(await confirm({
        title: "Replace your unfinished casting?",
        body: "You have a new casting you haven't created yet. Duplicating replaces it.",
        confirmLabel: "Replace",
        cancelLabel: "Keep it",
      }))
    ) {
      return;
    }
    setDraft(draftFrom(job));
    setNewOpen(true);
  }

  /** Take a deleted casting off the list, and move focus to its neighbour. */
  function removeDeleted(job: Job) {
    const i = visibleJobs.findIndex((j) => j.id === job.id);
    const neighbour = i === -1 ? undefined : (visibleJobs[i + 1] ?? visibleJobs[i - 1]);
    focusAfterDelete.current = neighbour?.id ?? "";
    setDeletingJob(null);
    updateJobs((prev) => prev.filter((j) => j.id !== job.id));
  }

  function onCreated(job: Job) {
    setNewOpen(false);
    setDraft(emptyDraft());
    // A new casting has nothing in it yet, so there's no need to reload the list.
    const created: Job = {
      ...job,
      submissions: [{ count: 0 }],
      stats: { new: 0, shortlisted: 0, booked: 0, rejected: 0 },
      latest_submission_at: null,
      active_links: 0,
    };
    updateJobs((prev) => [created, ...prev.filter((j) => j.id !== job.id)]);
    // Make sure the new one is on screen.
    const kind = job.type === "registration" ? "registrations" : job.status === "closed" ? "closed" : "open";
    if (show !== "all" && show !== kind) changeShow("all");
    if (query) changeQuery("");
    setHighlightId(job.id);
    setTimeout(() => setHighlightId((id) => (id === job.id ? null : id)), 2400);
    toast(`Created “${job.title}”`, { tone: "success", action: { label: "Copy link", onClick: () => copyLink(created, "menu") } });
  }

  function changeSort(v: SortKey) {
    setSortBy(v);
  }
  function changeShow(v: ShowKey) {
    setShow(v);
  }
  function changeQuery(v: string, { typing = false } = {}) {
    typed.current = typing;
    setQuery(v);
  }

  /* ---------- what's on screen ---------- */

  const counts = {
    all: jobs.length,
    open: jobs.filter((j) => j.type !== "registration" && j.status === "open").length,
    closed: jobs.filter((j) => j.type !== "registration" && j.status !== "open").length,
    registrations: jobs.filter((j) => j.type === "registration").length,
  };
  const q = query.trim().toLowerCase();
  const visibleJobs = jobs
    .filter((j) => {
      if (show === "open" && (j.type === "registration" || j.status !== "open")) return false;
      if (show === "closed" && (j.type === "registration" || j.status === "open")) return false;
      if (show === "registrations" && j.type !== "registration") return false;
      if (q && !j.title.toLowerCase().includes(q) && !j.slug.includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      switch (sortBy) {
        case "oldest":
          return Date.parse(a.created_at) - Date.parse(b.created_at);
        case "title":
          return a.title.localeCompare(b.title, "en-AU", { sensitivity: "base" });
        case "submissions":
          return submissionCount(b) - submissionCount(a);
        default:
          return Date.parse(b.created_at) - Date.parse(a.created_at);
      }
    });

  if (phase === "signed-out") {
    return <LoginForm onSignedIn={handleSignedIn} />;
  }
  if (phase === "checking") {
    return <CheckingScreen />;
  }

  const filtered = show !== "all" || q !== "";

  return (
    <div className="min-h-screen bg-white">
      <AdminHeader
        current="/admin"
        actions={
          <button type="button" onClick={openNew} className="btn btn-primary btn-sm max-sm:hidden" aria-keyshortcuts="N" title="New casting (N)">
            + New casting
          </button>
        }
      />

      <main id="main" className="mx-auto max-w-5xl px-5 py-8 sm:px-6">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold">
            Castings
          </h1>
          {/* On phones the header has no room for it, so it sits next to the title. */}
          <button type="button" onClick={openNew} className="btn btn-primary btn-sm sm:hidden">
            + New casting
          </button>
        </div>

        {showToolbar && (
          <div className="mb-4 flex flex-wrap items-center gap-2 md:flex-nowrap md:gap-3">
            <div className="relative min-w-0 flex-1 md:max-w-64">
              <svg
                className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-neutral-400"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5L14 14" />
              </svg>
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => changeQuery(e.target.value, { typing: true })}
                onBlur={() => {
                  if (addressTimer.current) syncAddress();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query) {
                    e.preventDefault();
                    changeQuery("");
                  }
                }}
                placeholder="Search castings"
                aria-label="Search castings"
                aria-keyshortcuts="/"
                className="field field-sm pl-8"
              />
            </div>
            <div className="shrink-0 md:order-last md:ml-auto">
              <ListMenu
                label="Sort castings"
                items={SORTS.map((key) => ({
                  label: SORT_LABELS[key],
                  checked: sortBy === key,
                  onSelect: () => changeSort(key),
                }))}
                trigger={(props) => (
                  <button {...props} aria-label={`Sort: ${SORT_LABELS[sortBy]}`} title="Sort" className="btn btn-secondary btn-sm gap-1.5 px-3">
                    <svg className="size-3.5 text-neutral-600" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 3v10M2.5 10.5L5 13l2.5-2.5M11 13V3M8.5 5.5L11 3l2.5 2.5" />
                    </svg>
                    <span className="max-sm:hidden">{SORT_LABELS[sortBy]}</span>
                  </button>
                )}
              />
            </div>
            {/*
              On a small phone with big counts the filter can be wider than the screen.
              Then it slides sideways on its own (edge to edge), and the page never does.
              The padding leaves room for the focus ring.
            */}
            <div
              ref={showScrollerRef}
              className="hide-scrollbar -mx-5 -my-1 w-[calc(100%+2.5rem)] overflow-x-auto overscroll-x-contain px-5 py-1 sm:mx-0 sm:my-0 sm:w-full sm:overflow-visible sm:p-0 md:w-auto"
            >
              <div className="segmented w-max min-w-full md:min-w-0" role="group" aria-label="Show">
                {SHOWS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={show === key}
                    onClick={() => changeShow(key)}
                    className="flex-1 justify-center px-1.5 md:flex-none md:px-2.5"
                  >
                    {key === "all" ? "All" : key === "open" ? "Open" : key === "closed" ? "Closed" : "Registrations"}
                    {key !== "all" && counts[key] > 0 && (
                      <span className={`ml-1 tabular-nums ${show === key ? "text-white/75" : "text-neutral-500"}`}>{counts[key]}</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <NewCastingModal
          open={newOpen}
          draft={draft}
          existing={jobs}
          onDraftChange={setDraft}
          onClose={() => setNewOpen(false)}
          onSignedOut={signOut}
          onCreated={onCreated}
        />

        {editingJob && (
          <EditCastingModal
            key={editingJob.id}
            job={editingJob}
            onClose={() => setEditingJob(null)}
            onSignedOut={signOut}
            onSaved={(saved) => {
              setEditingJob(null);
              // The saved row comes back whole; its counts haven't changed, so keep them.
              updateJobs((prev) => prev.map((j) => (j.id === saved.id ? { ...j, ...saved, submissions: j.submissions } : j)));
              toast("Changes saved");
            }}
          />
        )}

        {deletingJob && (
          <DeleteCastingModal
            key={deletingJob.id}
            job={deletingJob}
            onClose={() => setDeletingJob(null)}
            onSignedOut={signOut}
            onCloseInstead={() => {
              const job = deletingJob;
              setDeletingJob(null);
              setStatus(job, "closed");
            }}
            onDeleted={() => {
              const job = deletingJob;
              removeDeleted(job);
              toast(`Deleted “${job.title}”`);
            }}
            onGone={() => {
              const job = deletingJob;
              removeDeleted(job);
              toast(`“${job.title}” was already deleted.`);
            }}
          />
        )}

        {linkFor && <LinkModal job={linkFor} onClose={() => setLinkFor(null)} />}

        {phase === "loading" ? (
          <ListSkeleton />
        ) : phase === "error" ? (
          <ErrorState title="Couldn't load castings." message="Check your connection and try again." onRetry={retry} className="card" />
        ) : jobs.length === 0 ? (
          <div className="card flex flex-col items-center px-6 py-14 text-center">
            <p className="text-base font-semibold text-nice-black">No castings yet</p>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">Create one and share its link. Applications will show up here.</p>
            <button type="button" onClick={openNew} className="btn btn-primary btn-sm mt-5">
              + New casting
            </button>
          </div>
        ) : visibleJobs.length === 0 ? (
          <div className="card flex flex-col items-center px-6 py-12 text-center">
            <p className="text-sm text-neutral-600">
              {q
                ? `Nothing matches “${query.trim()}”${show !== "all" ? ` in ${show === "registrations" ? "registrations" : `${show} castings`}` : ""}.`
                : show === "registrations"
                  ? "No registrations yet."
                  : `No ${show} castings.`}
            </p>
            <button
              type="button"
              onClick={() => {
                changeQuery("");
                changeShow("all");
              }}
              className="btn btn-secondary btn-sm mt-4"
            >
              Show all castings
            </button>
          </div>
        ) : (
          <>
            {filtered && (
              <p role="status" className="sr-only">
                {visibleJobs.length} shown
              </p>
            )}
            <div className="space-y-3">
              {visibleJobs.map((job) => (
                <CastingCard
                  key={job.id}
                  job={job}
                  isNew={hasNew(job, seen[job.id])}
                  highlighted={highlightId === job.id}
                  copied={copiedId === job.id}
                  onCopy={(from) => copyLink(job, from)}
                  onSetStatus={(status) => setStatus(job, status)}
                  onSetVisibility={(visibility) => setVisibility(job, visibility)}
                  onEdit={() => setEditingJob(job)}
                  onDuplicate={() => duplicate(job)}
                  onDelete={() => setDeletingJob(job)}
                />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/** Shown when the browser won't let us copy: the link, selected, ready to copy by hand. */
function LinkModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const link = publicLink(job);
  return (
    <Modal
      open
      onClose={onClose}
      title="Copy the link"
      description="Your browser blocked copying. Copy it from here."
      size="sm"
      footer={
        <>
          <a href={`/${job.slug}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            Open page
          </a>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <input
        readOnly
        value={link}
        data-autofocus=""
        onFocus={(e) => e.currentTarget.select()}
        aria-label={`Link to ${job.title}`}
        className="field"
      />
    </Modal>
  );
}

/**
 * While we check the sign-in: the logo where the sign-in puts it, so nothing jumps
 * if that's what follows, and a small spinner if the check takes a moment.
 */
function CheckingScreen() {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 pb-[10vh]">
      <Image src="/nice-people-logo.png" alt="Nice People" width={108} height={48} className="mb-8" unoptimized priority />
      {/* Same height as the sign-in form, so the logo sits in the same place. */}
      <div className="flex h-[108px] w-full max-w-sm items-start justify-center pt-3.5 text-neutral-500">
        <span className="animate-[fadeImage_200ms_ease-out_600ms_both]">
          <Spinner label="Checking you're signed in…" />
        </span>
      </div>
    </main>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      <p role="status" className="sr-only">
        Loading castings…
      </p>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="card p-4 sm:p-5">
          <Skeleton className="h-5 w-1/2 max-w-72" />
          <Skeleton className="mt-2.5 h-4 w-3/4 max-w-96" />
          <Skeleton className="mt-4 h-4 w-28" />
        </div>
      ))}
    </div>
  );
}
