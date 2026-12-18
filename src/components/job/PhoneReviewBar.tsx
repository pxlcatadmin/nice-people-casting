"use client";

import { useState } from "react";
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

/**
 * Phones only: previous, Shortlist, more, next, always in reach at the
 * bottom of the screen, so reviewing doesn't mean scrolling for every person.
 */
export function PhoneReviewBar({
  status,
  saving,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onStatus,
}: {
  status: Status;
  saving: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onStatus: (status: Status) => void;
}) {
  const shortlisted = status === "shortlisted";
  const mark = (s: Status) => (status === s ? <span aria-hidden="true">✓</span> : null);
  // Toasts sit above this bar while it's on screen.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useToastOffset(bar);
  return (
    <div
      ref={setBar}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-nice-border bg-white/95 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center gap-2">
        <button type="button" onClick={onPrev} disabled={!hasPrev} aria-label="Previous person" className="btn btn-secondary size-11 shrink-0 p-0 disabled:opacity-30">
          <Chevron dir="left" />
        </button>
        <button
          type="button"
          onClick={() => onStatus(shortlisted ? "new" : "shortlisted")}
          aria-pressed={shortlisted}
          className={`btn h-11 min-w-0 flex-1 gap-2 font-semibold ${
            shortlisted ? "border-transparent bg-nice-green text-white" : "btn-primary"
          }`}
        >
          {saving ? <Spinner /> : <StarIcon filled={shortlisted} />}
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
