"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, Suspense } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import VideoEmbed from "@/components/VideoEmbed";
import { StatePage } from "@/components/ui/StatePage";
import { ErrorState } from "@/components/ui/ErrorState";
import { usePageTitle } from "@/components/ui/usePageTitle";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { useToast } from "@/components/ui/UIProvider";
import { NoteField } from "@/components/client/NoteField";
import { useShortlistWrites, type WriteResult } from "@/components/client/useShortlistWrites";
import { useNoteDrafts } from "@/components/client/useNoteDrafts";
import { type ShortlistPerson, type ShareData } from "@/components/client/types";
import { PersonCard } from "@/components/client/PersonCard";
import { HeartIcon } from "@/components/client/icons";
import { PicksSheet } from "@/components/client/PicksSheet";
import {
  ShortlistHeader,
  ShortlistSkeleton,
  DeadLinkPage,
  type DeadReason,
} from "@/components/client/ShortlistStates";

type PublicSubmission = ShortlistPerson;

type RoleGroup = { key: string; role: string | null; people: PublicSubmission[] };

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
  const [currentPhoto, setCurrentPhoto] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  usePageTitle(data?.job.title);

  const toast = useToast();
  const selectionsOffShown = useRef(false);
  const { write, flushNow } = useShortlistWrites(token);

  /** A save came back saying the link is gone or picks are off: show that. */
  const handleWriteResult = useCallback((result: WriteResult) => {
    if (result.ok) return;
    if (result.dead) {
      setDeadNote("Your last change wasn't saved.");
      setDead(result.dead);
    } else if (result.selectionsOff) {
      if (!selectionsOffShown.current) {
        selectionsOffShown.current = true;
        toast("Picks have been switched off for this link.");
      }
      setData((prev) => (prev ? { ...prev, allow_selections: false } : prev));
    }
  }, [toast]);

  const notes = useNoteDrafts({ write, flushNow, onResult: handleWriteResult });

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

  // "Your picks" filter on the grid, and the picks review sheet.
  const [onlyPicks, setOnlyPicks] = useState(false);
  const [picksOpen, setPicksOpen] = useState(false);
  // Who the sheet lists: the picks when it opened (un-hearting in it keeps the row).
  const [sheetIds, setSheetIds] = useState<string[]>([]);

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

  // Grid scroll position to come back to, and whether opening the person
  // added a history entry (a shared ?p= link opens straight into a person).
  const gridScroll = useRef(0);
  const pushedPerson = useRef(false);

  const openPerson = useCallback((id: string) => {
    gridScroll.current = window.scrollY;
    pushedPerson.current = true;
    setCurrentPhoto(0);
    window.history.pushState(null, "", `${pathname}?p=${encodeURIComponent(id)}`);
  }, [pathname]);

  /** Previous / next person: replaces the entry, so one Back returns to the grid. */
  const showPerson = useCallback((id: string) => {
    setCurrentPhoto(0);
    window.history.replaceState(null, "", `${pathname}?p=${encodeURIComponent(id)}`);
  }, [pathname]);

  const closePerson = useCallback(() => {
    if (pushedPerson.current) window.history.back();
    else window.history.replaceState(null, "", pathname);
  }, [pathname]);

  // A person opens at the top; closing goes back to where the grid was.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (activeId) {
      window.scrollTo(0, 0);
      wasOpen.current = true;
    } else if (wasOpen.current) {
      wasOpen.current = false;
      pushedPerson.current = false;
      window.scrollTo(0, gridScroll.current);
    }
  }, [activeId]);

  // A ?p= for someone who isn't on this shortlist: just show the grid.
  useEffect(() => {
    if (data && activeParam && !everyone.some((s) => s.id === activeParam)) {
      window.history.replaceState(null, "", pathname);
    }
  }, [data, activeParam, everyone, pathname]);

  const commitAllNotes = notes.commitAll;
  const openPicks = useCallback(() => {
    setSheetIds(everyone.filter((s) => s.selected).map((s) => s.id));
    setPicksOpen(true);
  }, [everyone]);
  const closePicks = useCallback(() => {
    // Closing removes the note fields without a blur: save what was typed.
    commitAllNotes();
    setPicksOpen(false);
  }, [commitAllNotes]);

  // Keyboard navigation in detail view
  useEffect(() => {
    if (activeIndex === -1) return;
    const handleKey = (e: KeyboardEvent) => {
      // Never while typing a note (arrows move the caret, Escape leaves the field).
      if (shouldIgnoreHotkey(e)) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (activeIndex < ordered.length - 1) showPerson(ordered[activeIndex + 1].id);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (activeIndex > 0) showPerson(ordered[activeIndex - 1].id);
      } else if (e.key === "Escape") {
        closePerson();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeIndex, ordered, showPerson, closePerson]);

  // Save the note of the person being left (next, previous, back, Escape).
  // Leaving removes the field without a blur, so this is what saves it.
  const commitNote = notes.commit;
  useEffect(() => {
    if (!activeId) return;
    return () => commitNote(activeId);
  }, [activeId, commitNote]);

  // Preload the next person's photos
  useEffect(() => {
    if (activeIndex === -1) return;
    const next = ordered[activeIndex + 1];
    next?.photos.forEach((url) => {
      const img = new window.Image();
      img.src = url;
    });
  }, [activeIndex, ordered]);

  // Undo and Try again run later, from a toast: always use the latest setPick.
  const setPickRef = useRef<(id: string, selected: boolean) => void>(() => {});

  const applyPick = useCallback((id: string, selected: boolean) => {
    setData((prev) => prev ? {
      ...prev,
      submissions: prev.submissions.map((s) => (s.id === id ? { ...s, selected } : s)),
    } : prev);
  }, []);

  /**
   * Heart or un-heart someone. The heart changes straight away; if the save
   * fails it goes back to what the server has and a message offers Try again.
   * Un-hearting offers Undo (the note is kept either way).
   */
  const setPick = useCallback((id: string, selected: boolean) => {
    if (!data?.allow_selections) return;
    const sub = data.submissions.find((s) => s.id === id);
    if (!sub || sub.selected === selected) return;

    // Save a half-typed note first: un-hearting hides the field.
    notes.commit(id);

    const tap = (pickTaps.current.get(id) ?? 0) + 1;
    pickTaps.current.set(id, tap);
    applyPick(id, selected);
    if (selected) setBounceId(id);

    const name = sub.first_name;
    let undoToast: number | null = null;
    if (!selected) {
      undoToast = toast(`${name} removed from your picks`, {
        action: { label: "Undo", onClick: () => setPickRef.current(id, true) },
      });
    }

    write(id, { selected }).then((result) => {
      if (result.ok) {
        savedPicks.current.set(id, selected);
        return;
      }
      if (undoToast !== null) toast.dismiss(undoToast);
      if (result.dead || result.selectionsOff) {
        handleWriteResult(result);
        return;
      }
      // A newer tap on this person is in charge of what the heart shows.
      if (pickTaps.current.get(id) !== tap) return;
      applyPick(id, savedPicks.current.get(id) ?? !selected);
      if (result.gone) {
        toast(`Couldn't save. ${name} is no longer on this shortlist.`, { tone: "error" });
      } else {
        toast(`Couldn't save your pick of ${name}. Check your connection.`, {
          tone: "error",
          action: { label: "Try again", onClick: () => setPickRef.current(id, selected) },
        });
      }
    });
  }, [data, notes, write, handleWriteResult, applyPick, toast]);

  useEffect(() => {
    setPickRef.current = setPick;
  });

  const toggleSelection = useCallback((id: string) => {
    const sub = data?.submissions.find((s) => s.id === id);
    if (sub) setPick(id, !sub.selected);
  }, [data, setPick]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent, photosLength: number) => {
    if (!touchStart.current) return;
    const dx = e.changedTouches[0].clientX - touchStart.current.x;
    const dy = e.changedTouches[0].clientY - touchStart.current.y;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
      if (dx < 0 && currentPhoto < photosLength - 1) {
        setCurrentPhoto((p) => p + 1);
      } else if (dx > 0 && currentPhoto > 0) {
        setCurrentPhoto((p) => p - 1);
      }
    }
    touchStart.current = null;
  };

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
      onClose={closePicks}
      people={sheetIds
        .map((id) => everyone.find((s) => s.id === id))
        .filter((s): s is ShortlistPerson => Boolean(s))}
      pickedCount={selectedCount}
      notes={notes}
      onTogglePick={toggleSelection}
      onOpenPerson={(id) => {
        closePicks();
        if (active) showPerson(id);
        else openPerson(id);
      }}
      onlyPicks={onlyPicks}
      onShowOnlyPicks={() => {
        setOnlyPicks(true);
        closePicks();
      }}
    />
  );

  // ========== DETAIL VIEW ==========
  if (active) {
    return (
      <div className="min-h-screen bg-white">
        {picksSheet}
        {/* Header */}
        <div className="sticky top-0 bg-white/90 backdrop-blur-sm border-b border-nice-border z-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
            <button onClick={closePerson} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
              Back
            </button>
            <span className="text-xs text-gray-400">{activeIndex + 1} of {ordered.length}</span>
            <div className="flex items-center gap-1">
              {data.allow_selections && (
                <button
                  type="button"
                  onClick={openPicks}
                  aria-haspopup="dialog"
                  aria-label={`Your picks: ${selectedCount}`}
                  className="btn btn-ghost btn-sm mr-1 gap-1.5 tabular-nums"
                >
                  <HeartIcon filled={selectedCount > 0} className={`size-4 ${selectedCount > 0 ? "text-red-400" : ""}`} />
                  {selectedCount}
                </button>
              )}
              <button
                onClick={() => activeIndex > 0 && showPerson(ordered[activeIndex - 1].id)}
                disabled={activeIndex === 0}
                className="w-8 h-8 rounded-full border border-nice-border flex items-center justify-center text-gray-400 hover:border-gray-400 disabled:opacity-30 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
              </button>
              <button
                onClick={() => activeIndex < ordered.length - 1 && showPerson(ordered[activeIndex + 1].id)}
                disabled={activeIndex === ordered.length - 1}
                className="w-8 h-8 rounded-full border border-nice-border flex items-center justify-center text-gray-400 hover:border-gray-400 disabled:opacity-30 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
          <div className="flex flex-col lg:flex-row gap-6 lg:gap-10">
            {/* Photos */}
            <div className="flex-1 flex flex-col">
              {active.photos.length > 0 ? (
                <>
                  <div
                    className="relative rounded-2xl overflow-hidden bg-nice-gray aspect-[3/4] sm:aspect-auto sm:flex-1"
                    onTouchStart={handleTouchStart}
                    onTouchEnd={(e) => handleTouchEnd(e, active.photos.length)}
                  >
                    <img
                      key={`${active.id}-${currentPhoto}`}
                      src={active.photos[currentPhoto]}
                      alt={`${active.first_name} ${active.last_name}`}
                      className="w-full h-full object-contain animate-fade-image"
                    />
                    {active.photos.length > 1 && (
                      <>
                        <button
                          onClick={() => setCurrentPhoto((p) => Math.max(0, p - 1))}
                          className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/30 text-white rounded-full flex items-center justify-center hover:bg-black/50 transition-colors disabled:opacity-0"
                          disabled={currentPhoto === 0}
                        >
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                        </button>
                        <button
                          onClick={() => setCurrentPhoto((p) => Math.min(active.photos.length - 1, p + 1))}
                          className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/30 text-white rounded-full flex items-center justify-center hover:bg-black/50 transition-colors disabled:opacity-0"
                          disabled={currentPhoto === active.photos.length - 1}
                        >
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                        </button>
                      </>
                    )}
                    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/40 text-white text-xs px-3 py-1 rounded-full">
                      {currentPhoto + 1} / {active.photos.length}
                    </div>
                  </div>
                  {active.photos.length > 1 && (
                    <div className="flex gap-2 mt-3 overflow-x-auto hide-scrollbar">
                      {active.photos.map((photo, i) => (
                        <button
                          key={i}
                          onClick={() => setCurrentPhoto(i)}
                          className={`w-14 h-14 rounded-lg overflow-hidden border-2 transition-colors flex-shrink-0 ${i === currentPhoto ? "border-nice-black" : "border-transparent"}`}
                        >
                          <img src={photo} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="aspect-[3/4] rounded-2xl bg-nice-gray flex items-center justify-center text-gray-300 text-4xl font-light">
                  {active.first_name[0]}{active.last_name[0]}
                </div>
              )}
            </div>

            {/* Details */}
            <div className="lg:w-80 space-y-6 pb-8">
              <div>
                <h1 className="text-2xl font-semibold">{active.first_name} {active.last_name}</h1>
                {active.booked && <span className="badge badge-neutral mt-2">Booked</span>}
                {active.instagram && (
                  <a
                    href={`https://instagram.com/${active.instagram.replace("@", "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-gray-400 hover:text-gray-600 mt-1 inline-block"
                  >
                    {active.instagram.startsWith("@") ? active.instagram : `@${active.instagram}`}
                  </a>
                )}
              </div>

              {/* Selection button */}
              {data.allow_selections && (
                <div>
                  <button
                    onClick={() => toggleSelection(active.id)}
                    className={`w-full py-3 rounded-full text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                      active.selected
                        ? "bg-nice-green text-white"
                        : "border border-nice-border text-gray-500 hover:border-gray-400"
                    }`}
                  >
                    <svg
                      className={`w-4 h-4 ${bounceId === active.id && active.selected ? "motion-safe:animate-[heartBounce_0.3s_ease]" : ""}`}
                      onAnimationEnd={() => setBounceId(null)}
                      fill={active.selected ? "currentColor" : "none"}
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                    </svg>
                    {active.selected ? "Selected" : "Select"}
                  </button>
                  {active.selected && (
                    <NoteField
                      key={active.id}
                      id={active.id}
                      firstName={active.first_name}
                      value={notes.valueFor(active.id, active.selection_note)}
                      status={notes.statusFor(active.id)}
                      onChange={(text) => notes.change(active.id, text)}
                      onCommit={() => notes.commit(active.id)}
                      onRetry={() => notes.retry(active.id)}
                      className="mt-4 animate-fade-in"
                    />
                  )}
                </div>
              )}

              {/* Details grid */}
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                  {active.role && <DetailPair label="Role" value={active.role} />}
                  {active.height_cm && <DetailPair label="Height" value={`${active.height_cm}cm`} />}
                  {active.gender && <DetailPair label="Gender" value={active.gender} />}
                  {active.hair_color && <DetailPair label="Hair" value={active.hair_color} />}
                  {active.eye_color && <DetailPair label="Eyes" value={active.eye_color} />}
                </div>

                {active.experience_level && active.experience_level !== "none" && (
                  <div>
                    <p className="text-gray-400 text-xs uppercase tracking-wide mb-1">Experience</p>
                    <p className="text-gray-600 capitalize">{active.experience_level.replace("_", " ")}</p>
                    {active.experience_notes && (
                      <p className="text-gray-400 mt-1">{active.experience_notes}</p>
                    )}
                  </div>
                )}

                {active.self_tape_url && (
                  <div>
                    <p className="text-gray-400 text-xs uppercase tracking-wide mb-2">Self Tape</p>
                    <VideoEmbed url={active.self_tape_url} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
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
        </div>

        {data.allow_selections && (selectedCount > 0 || onlyPicks) && (
          <div className="segmented mb-6" role="group" aria-label="Show">
            <button type="button" aria-pressed={!onlyPicks} onClick={() => setOnlyPicks(false)}>
              Everyone <span className="ml-1 tabular-nums opacity-70">{peopleCount}</span>
            </button>
            <button type="button" aria-pressed={onlyPicks} onClick={() => setOnlyPicks(true)}>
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
                  canPick={data.allow_selections}
                  bounce={bounceId === s.id}
                  onOpen={() => openPerson(s.id)}
                  onTogglePick={() => toggleSelection(s.id)}
                  onBounceEnd={() => setBounceId(null)}
                />
              ))}
            </ul>
          </section>
        ))}
      </main>

      {/* Floating picks button: opens the review sheet */}
      {data.allow_selections && selectedCount > 0 && (
        <button
          type="button"
          onClick={openPicks}
          aria-haspopup="dialog"
          className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 inline-flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-nice-black px-5 text-sm font-medium text-white shadow-lg animate-fade-in hover:bg-neutral-800"
        >
          <HeartIcon filled className="size-4 text-red-400" />
          Your picks · <span className="tabular-nums">{selectedCount}</span>
        </button>
      )}
    </div>
  );
}

function DetailPair({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-gray-400 text-xs">{label}</p>
      <p className="text-gray-700">{value}</p>
    </div>
  );
}
