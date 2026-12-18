"use client";

import { Spinner } from "@/components/ui/Spinner";
import { statusMeta, type Status } from "./model";

/** Read-only status label: New, Shortlisted, Booked, Rejected. */
export function StatusBadge({ status, className = "" }: { status: string; className?: string }) {
  const meta = statusMeta(status);
  return <span className={`badge ${meta.badge} ${className}`}>{meta.label}</span>;
}

export function StarIcon({ filled, className = "size-4" }: { filled?: boolean; className?: string }) {
  return (
    <svg className={className} fill={filled ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
      />
    </svg>
  );
}

/**
 * The big Shortlist button. Shortlisted turns it green; pressing it again
 * moves the person back to New (with an Undo toast from the page).
 */
export function ShortlistButton({
  status,
  saving,
  onChange,
  className = "",
}: {
  status: Status;
  saving?: boolean;
  onChange: (next: Status) => void;
  className?: string;
}) {
  const on = status === "shortlisted";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-keyshortcuts="S"
      onClick={() => onChange(on ? "new" : "shortlisted")}
      className={`btn btn-lg w-full font-semibold ${
        on ? "bg-nice-green text-white shadow-[0_0_16px_rgba(34,197,94,0.4)]" : "btn-primary"
      } ${className}`}
    >
      {saving ? <Spinner /> : <StarIcon filled={on} />}
      {on ? "Shortlisted" : "Shortlist"}
    </button>
  );
}

/**
 * Book and Reject, under the Shortlist button. Each sets that status; pressing
 * the one that is on moves the person back to New.
 */
export function BookRejectButtons({
  status,
  onChange,
}: {
  status: Status;
  onChange: (next: Status) => void;
}) {
  const booked = status === "booked";
  const rejected = status === "rejected";
  return (
    <div className="mt-2 flex gap-2">
      <button
        type="button"
        aria-pressed={booked}
        aria-keyshortcuts="B"
        onClick={() => onChange(booked ? "new" : "booked")}
        className={`btn btn-sm flex-1 ${booked ? "border border-sky-200 bg-sky-50 text-sky-700" : "btn-secondary"}`}
      >
        {booked && <CheckIcon />}
        {booked ? "Booked" : "Book"}
      </button>
      <button
        type="button"
        aria-pressed={rejected}
        aria-keyshortcuts="R"
        onClick={() => onChange(rejected ? "new" : "rejected")}
        className={`btn btn-sm flex-1 ${rejected ? "border border-red-200 bg-red-50 text-red-700" : "btn-secondary"}`}
      >
        {rejected && <CheckIcon />}
        {rejected ? "Rejected" : "Reject"}
      </button>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
