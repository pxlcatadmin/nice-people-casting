"use client";

import { useEffect, useState } from "react";
import { Menu } from "@/components/ui/Menu";
import { Spinner } from "@/components/ui/Spinner";
import { useToastOffset } from "@/components/ui/useToastOffset";
import { StarIcon } from "./StatusControls";
import type { Status } from "./model";

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={dir === "left" ? "M15 19l-7-7 7-7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}

/** How far up toasts reach from their bottom edge: three stacked (the most shown). */
const ALL_TOASTS = 160;
/** How far up the newest toast reaches, even on two lines. */
const ONE_TOAST = 52;
/** Room between a toast and what it sits above, the same as above the bar. */
const GAP = 16;

/**
 * Phones only: back to the grid, previous, Shortlist, more, next, always in
 * reach at the bottom of the screen, so reviewing doesn't mean scrolling for
 * every person.
 * Pass the slideshow's photo and self tape column as `media`: its rows marked
 * data-toast-above are kept clear of toasts too.
 */
export function PhoneReviewBar({
  status,
  saving,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onStatus,
  onBack,
  backTo,
  media,
}: {
  status: Status;
  saving: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onStatus: (status: Status) => void;
  /** Back to Grid or Table (whichever you came from). */
  onBack: () => void;
  backTo: "grid" | "table";
  media?: HTMLElement | null;
}) {
  const shortlisted = status === "shortlisted";
  const mark = (s: Status) => (status === s ? <span aria-hidden="true">✓</span> : null);
  // Toasts sit above this bar while it's on screen.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useToastOffset(bar);
  // The page scrolls under the bar, so the photo strip (Make first, Hide) and a
  // self tape's controls pass through the toasts' spot just above it. While
  // they're there the toasts sit above them instead, and go back down once
  // they've scrolled away. Never off the top of the screen: with room up there
  // for one toast only, they move just when the newest would cover a row.
  const [lift, setLift] = useState<number | null>(null);
  useEffect(() => {
    if (!bar || !media) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const resting = bar.getBoundingClientRect().top - GAP; // the toasts' bottom edge, by the bar
      const rows = [...media.querySelectorAll<HTMLElement>("[data-toast-above]")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.height > 0 && r.top < resting + GAP)
        .sort((a, b) => b.bottom - a.bottom);
      // Lowest first: once above one, the next one up may be in the way too.
      let spot = resting;
      for (const r of rows) {
        if (r.top < spot + GAP && r.bottom > spot - ALL_TOASTS) spot = r.top - GAP;
      }
      const newestCovers = rows.some((r) => r.bottom > resting - ONE_TOAST);
      const move = spot < resting && (spot >= ALL_TOASTS || (newestCovers && spot >= ONE_TOAST));
      setLift(move ? Math.ceil(window.innerHeight - spot) : null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Hidden photos, uploads, the next person or the self tape move them without a scroll.
    const observer = new ResizeObserver(schedule);
    observer.observe(media);
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
      setLift(null);
    };
  }, [bar, media]);
  useToastOffset(lift);
  return (
    <div
      ref={setBar}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-nice-border bg-white/95 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur max-[359px]:px-3 lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center gap-2 max-[359px]:gap-1.5">
        <button
          type="button"
          onClick={onBack}
          aria-label={backTo === "table" ? "Back to Table" : "Back to Grid"}
          className="btn btn-secondary size-11 shrink-0 p-0"
        >
          {backTo === "table" ? (
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          ) : (
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
              <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
              <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
              <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
            </svg>
          )}
        </button>
        <button type="button" onClick={onPrev} disabled={!hasPrev} aria-label="Previous person" className="btn btn-secondary size-11 shrink-0 p-0 disabled:opacity-30">
          <Chevron dir="left" />
        </button>
        <button
          type="button"
          onClick={() => onStatus(shortlisted ? "new" : "shortlisted")}
          aria-pressed={shortlisted}
          className={`btn h-11 min-w-0 flex-1 gap-2 font-semibold max-[359px]:px-2 ${
            shortlisted ? "border-transparent bg-nice-green text-white" : "btn-primary"
          }`}
        >
          {/* The narrowest phones have room for the word only. */}
          <span className="inline-flex max-[359px]:hidden">{saving ? <Spinner /> : <StarIcon filled={shortlisted} />}</span>
          {shortlisted ? "Shortlisted" : "Shortlist"}
        </button>
        <Menu
          label="More status options"
          align="end"
          trigger={(props) => (
            <button {...props} aria-label="More status options" className="btn btn-secondary size-11 shrink-0 p-0">
              <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="19" cy="12" r="1.75" />
              </svg>
            </button>
          )}
          items={[
            { label: <span className="flex w-full justify-between gap-4">Book {mark("booked")}</span>, onSelect: () => onStatus(status === "booked" ? "new" : "booked") },
            { label: <span className="flex w-full justify-between gap-4">Reject {mark("rejected")}</span>, onSelect: () => onStatus(status === "rejected" ? "new" : "rejected") },
            { label: <span className="flex w-full justify-between gap-4">Back to new {mark("new")}</span>, onSelect: () => onStatus("new"), disabled: status === "new" },
          ]}
        />
        <button type="button" onClick={onNext} disabled={!hasNext} aria-label="Next person" className="btn btn-secondary size-11 shrink-0 p-0 disabled:opacity-30">
          <Chevron dir="right" />
        </button>
      </div>
    </div>
  );
}
