"use client";

import { useState } from "react";
import { Menu } from "@/components/ui/Menu";
import { Spinner } from "@/components/ui/Spinner";
import { useToastOffset } from "@/components/ui/useToastOffset";
import type { Status } from "./model";

/**
 * Shows once anyone is ticked in Grid or Table: change everyone's status at
 * once, export them, or clear. On phones the less common actions sit in ⋯.
 */
export function BulkBar({
  count,
  total,
  busy,
  onSelectAll,
  onClear,
  onStatus,
  onExport,
}: {
  count: number;
  total: number;
  busy: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onStatus: (status: Status) => void;
  onExport: () => void;
}) {
  const btn = "btn btn-ghost btn-sm h-9 px-3 max-sm:h-11";
  // Toasts sit above the bar while it's showing.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useToastOffset(bar);
  return (
    <div
      ref={setBar}
      role="region"
      aria-label="Selected applicants"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-fit items-center gap-1 rounded-2xl border border-nice-border bg-white p-1.5 pl-4 shadow-lg sm:inset-x-6"
    >
      <p className="mr-1 whitespace-nowrap text-sm font-medium tabular-nums" aria-live="polite">
        {busy ? <Spinner className="mr-1.5 inline-block align-[-2px]" /> : null}
        {count} selected
      </p>
      {count < total && (
        <button type="button" onClick={onSelectAll} className={`${btn} hidden text-neutral-600 sm:inline-flex`}>
          Select all {total}
        </button>
      )}
      <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-nice-border sm:block" />
      <button type="button" disabled={busy} onClick={() => onStatus("shortlisted")} className={btn}>
        Shortlist
      </button>
      <button type="button" disabled={busy} onClick={() => onStatus("booked")} className={`${btn} hidden md:inline-flex`}>
        Book
      </button>
      <button type="button" disabled={busy} onClick={() => onStatus("rejected")} className={`${btn} hidden md:inline-flex`}>
        Reject
      </button>
      <span className="hidden md:contents">
        <button type="button" disabled={busy} onClick={() => onStatus("new")} className={btn}>
          Back to new
        </button>
        <button type="button" onClick={onExport} className={btn}>
          Export
        </button>
      </span>
      <span className="md:hidden">
        <Menu
          label="More for selected"
          align="end"
          trigger={(props) => (
            <button {...props} aria-label="More for selected" disabled={busy} className={`${btn} btn-icon w-9 max-sm:w-11`}>
              <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="19" cy="12" r="1.75" />
              </svg>
            </button>
          )}
          items={[
            { label: "Book", onSelect: () => onStatus("booked") },
            { label: "Reject", onSelect: () => onStatus("rejected") },
            { label: "Back to new", onSelect: () => onStatus("new") },
            "divider",
            { label: "Export CSV", onSelect: onExport },
            ...(count < total ? [{ label: `Select all ${total}`, onSelect: onSelectAll }] : []),
          ]}
        />
      </span>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        className={`${btn} btn-icon w-9 max-sm:w-11`}
      >
        <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
