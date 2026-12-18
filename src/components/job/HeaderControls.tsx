"use client";

import { IconButton } from "@/components/ui/IconButton";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { Spinner } from "@/components/ui/Spinner";

export function ChevronDown({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

export function ShareIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
    </svg>
  );
}

export function DotsIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

/**
 * Whether the casting takes applications. Looks like a control (chevron), and
 * opens a small menu, so it can't be flipped by accident.
 */
export function JobStatusMenu({
  status,
  saving,
  slug,
  onSetStatus,
}: {
  status: string;
  saving?: boolean;
  slug: string;
  onSetStatus: (status: "open" | "closed") => void;
}) {
  const open = status === "open";
  const items: MenuItem[] = [
    open
      ? { label: "Close applications", onSelect: () => onSetStatus("closed") }
      : { label: "Reopen applications", onSelect: () => onSetStatus("open") },
    { label: "View application form", onSelect: () => window.open(`/${slug}`, "_blank", "noopener") },
  ];
  return (
    <Menu
      align="start"
      label="Applications"
      items={items}
      trigger={(props) => (
        <button
          {...props}
          aria-label={`Applications ${open ? "open" : "closed"}. Change`}
          className="btn btn-secondary btn-sm h-7 gap-1.5 px-2.5 text-xs"
        >
          {saving ? (
            <Spinner />
          ) : (
            <span aria-hidden="true" className={`size-1.5 rounded-full ${open ? "bg-green-500" : "bg-neutral-400"}`} />
          )}
          {open ? "Open" : "Closed"}
          <ChevronDown className="size-3 text-neutral-500" />
        </button>
      )}
    />
  );
}

/** The ⋯ button with the page's less common actions. */
export function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
  return (
    <Menu
      label={label}
      items={items}
      trigger={(props) => (
        <IconButton {...props} variant="secondary" aria-label={label}>
          <DotsIcon />
        </IconButton>
      )}
    />
  );
}
