"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Menu } from "@/components/ui/Menu";
import { Skeleton } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm, useToast } from "@/components/ui/UIProvider";
import { linkLabel, linkState, type ShareLink } from "./model";
import { useMediaQuery } from "./useMediaQuery";

const EXPIRY_OPTIONS = [
  { value: "", label: "Never" },
  { value: "7", label: "In 7 days" },
  { value: "14", label: "In 14 days" },
  { value: "30", label: "In 30 days" },
];

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const urlFor = (token: string) => `${window.location.origin}/s/${token}`;

/** "14 Dec", or "14 Dec 2025" when it isn't this year. */
function shortDay(iso: string) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

const STATE_BADGE = {
  active: { label: "Active", className: "badge-green" },
  expired: { label: "Expired", className: "badge-amber" },
  off: { label: "Off", className: "badge-neutral" },
} as const;

/**
 * Make and manage the private client links for this casting. The page owns
 * the list (it also shows client picks in the views); this does the edits
 * and asks the page to reload.
 */
export function ShareModal({
  open,
  onClose,
  jobId,
  links,
  linksState,
  onReload,
  onLinkCount,
  nameOf,
}: {
  open: boolean;
  onClose: () => void;
  jobId: string;
  links: ShareLink[];
  linksState: "loading" | "ready" | "error";
  onReload: () => Promise<void>;
  /** How many people a client link would show (shortlisted or booked). */
  onLinkCount: number;
  nameOf: (submissionId: string) => string | null;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const ids = useId();
  const [clientName, setClientName] = useState("");
  const [allowPicks, setAllowPicks] = useState(true);
  const [expiry, setExpiry] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [manualCopy, setManualCopy] = useState<{ id: string; url: string } | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [openPicks, setOpenPicks] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const copiedTimer = useRef<number | null>(null);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const finePointer = useMediaQuery("(pointer: fine)");

  useEffect(() => () => {
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
  }, []);

  const copy = async (link: ShareLink, { quiet = false } = {}) => {
    const url = urlFor(link.token);
    try {
      await navigator.clipboard.writeText(url);
      setManualCopy(null);
      setCopiedId(link.id);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopiedId(null), 2000);
      return true;
    } catch {
      // No clipboard access (permissions, http): show the link to copy by hand.
      setManualCopy({ id: link.id, url });
      if (!quiet) toast("Couldn't copy automatically. Copy the link below.", { tone: "error" });
      return false;
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || onLinkCount === 0) return;
    setCreating(true);
    setCreateError("");
    try {
      const res = await fetch("/api/admin/share-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job_id: jobId,
          client_name: clientName,
          allow_selections: allowPicks,
          expires_at: expiry ? inDays(Number(expiry)) : null,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const link: ShareLink = await res.json();
      setClientName("");
      setExpiry("");
      setFreshId(link.id);
      window.setTimeout(() => setFreshId((id) => (id === link.id ? null : id)), 2500);
      await onReload();
      const copied = await copy({ ...link, selections: [], selection_count: 0, stale_selection_count: 0 }, { quiet: true });
      toast(copied ? "Link created and copied" : "Link created");
    } catch {
      setCreateError("Couldn't create the link. Try again.");
    } finally {
      setCreating(false);
    }
  };

  const patch = async (link: ShareLink, changes: Partial<ShareLink>, done: string, failed: string) => {
    setBusy((b) => new Set(b).add(link.id));
    try {
      const res = await fetch("/api/admin/share-links", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: link.id, ...changes }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await onReload();
      toast(done);
    } catch {
      toast(failed, { tone: "error" });
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(link.id);
        return next;
      });
    }
  };

  const remove = async (link: ShareLink) => {
    const ok = await confirm({
      title: "Delete this share link?",
      body: "The client will lose access. This can't be undone.",
      confirmLabel: "Delete link",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/share-links?id=${link.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      await onReload();
      toast(`Deleted ${linkLabel(link)}`);
    } catch {
      toast("Couldn't delete the link. Try again.", { tone: "error" });
    }
  };

  const togglePicks = (id: string) =>
    setOpenPicks((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const nobody = onLinkCount === 0;

  return (
    <Modal open={open} onClose={onClose} title="Share shortlist" description="A private page with everyone you've shortlisted or booked. No login needed." size="md">
      <form onSubmit={create} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <div>
            <label htmlFor={`${ids}-name`} className="label">
              Client name
            </label>
            <input
              id={`${ids}-name`}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="e.g. Hair brand (Sarah)"
              className="field max-sm:text-base"
              maxLength={120}
              autoComplete="off"
              // Straight into the name with a mouse; on touch screens this would
              // pop the keyboard over the links.
              data-autofocus={finePointer ? "" : undefined}
            />
          </div>
          <div>
            <label htmlFor={`${ids}-expiry`} className="label">
              Link expires
            </label>
            <select id={`${ids}-expiry`} value={expiry} onChange={(e) => setExpiry(e.target.value)} className="field max-sm:text-base">
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={allowPicks}
            onChange={(e) => setAllowPicks(e.target.checked)}
            className="size-4 accent-black"
          />
          Let the client pick favourites and leave notes
        </label>
        {createError && (
          <p role="alert" className="error-text">
            {createError}
          </p>
        )}
        <button type="submit" disabled={creating || nobody} className="btn btn-primary w-full">
          {creating && <Spinner />}
          Create link
        </button>
        {nobody && <p className="hint">Shortlist someone first. The client page shows shortlisted and booked people.</p>}
      </form>

      <div className="mt-6 border-t border-nice-border pt-5">
        <h3 className="mb-3 text-sm font-medium text-nice-black">
          Links{linksState === "ready" && links.length > 0 ? ` (${links.length})` : ""}
        </h3>

        {linksState === "loading" && links.length === 0 ? (
          <div className="space-y-3" aria-label="Loading links" role="status">
            {[0, 1].map((i) => (
              <div key={i} className="rounded-xl border border-nice-border p-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="mt-2 h-3 w-56" />
              </div>
            ))}
          </div>
        ) : linksState === "error" && links.length === 0 ? (
          <div className="rounded-xl border border-nice-border p-4 text-sm">
            <p className="text-neutral-600">Couldn&apos;t load the links.</p>
            <button type="button" onClick={() => onReload()} className="btn btn-secondary btn-sm mt-3">
              Try again
            </button>
          </div>
        ) : links.length === 0 ? (
          <p className="text-sm text-neutral-500">No links yet.</p>
        ) : (
          <ul className="space-y-2">
            {links.map((link) => {
              const state = linkState(link);
              const badge = STATE_BADGE[state];
              const canCopy = state === "active";
              const picksOpen = openPicks.has(link.id);
              const current = link.selections.filter((p) => p.on_shortlist);
              const meta = [
                `Created ${shortDay(link.created_at)}`,
                link.allow_selections ? "Client can pick" : "View only",
                link.expires_at
                  ? `${state === "expired" ? "Expired" : "Expires"} ${shortDay(link.expires_at)}`
                  : null,
              ].filter(Boolean);
              return (
                <li
                  key={link.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    freshId === link.id ? "border-nice-black bg-neutral-50" : "border-nice-border"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-nice-black">{linkLabel(link)}</span>
                        <span className={`badge ${badge.className}`}>{badge.label}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-neutral-500">{meta.join(" · ")}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => copy(link)}
                        disabled={!canCopy}
                        title={canCopy ? undefined : state === "off" ? "Turn the link on to copy it" : "This link has expired"}
                        className="btn btn-secondary btn-sm w-[5.5rem] max-sm:h-10"
                      >
                        {copiedId === link.id ? "Copied" : "Copy link"}
                      </button>
                      <Menu
                        label={`Actions for ${linkLabel(link)}`}
                        trigger={(props) => (
                          <button
                            {...props}
                            aria-label={`More actions for ${linkLabel(link)}`}
                            disabled={busy.has(link.id)}
                            className="btn btn-ghost btn-sm btn-icon size-8 p-0 max-sm:size-10"
                          >
                            {busy.has(link.id) ? (
                              <Spinner />
                            ) : (
                              <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <circle cx="5" cy="12" r="1.75" />
                                <circle cx="12" cy="12" r="1.75" />
                                <circle cx="19" cy="12" r="1.75" />
                              </svg>
                            )}
                          </button>
                        )}
                        items={[
                          {
                            label: "Open as the client sees it",
                            onSelect: () => window.open(`/s/${link.token}`, "_blank", "noopener"),
                          },
                          {
                            label: link.is_active ? "Turn off" : "Turn on",
                            onSelect: () =>
                              patch(
                                link,
                                { is_active: !link.is_active },
                                link.is_active ? `Turned off ${linkLabel(link)}` : `Turned on ${linkLabel(link)}`,
                                "Couldn't change the link. Try again."
                              ),
                          },
                          {
                            label: link.allow_selections ? "Make view only" : "Let the client pick",
                            onSelect: () =>
                              patch(
                                link,
                                { allow_selections: !link.allow_selections },
                                link.allow_selections ? "The link is view only now" : "The client can pick favourites now",
                                "Couldn't change the link. Try again."
                              ),
                          },
                          link.expires_at
                            ? {
                                label: "Remove expiry",
                                onSelect: () =>
                                  patch(link, { expires_at: null }, "The link no longer expires", "Couldn't change the link. Try again."),
                              }
                            : {
                                label: "Expire in 7 days",
                                onSelect: () =>
                                  patch(
                                    link,
                                    { expires_at: inDays(7) },
                                    `The link expires ${shortDay(inDays(7))}`,
                                    "Couldn't change the link. Try again."
                                  ),
                              },
                          "divider",
                          { label: "Delete link", danger: true, onSelect: () => remove(link) },
                        ]}
                      />
                    </div>
                  </div>

                  {manualCopy?.id === link.id && (
                    <div className="mt-2">
                      <label htmlFor={`${ids}-url-${link.id}`} className="sr-only">
                        Link for {linkLabel(link)}
                      </label>
                      <input
                        id={`${ids}-url-${link.id}`}
                        readOnly
                        value={manualCopy.url}
                        onFocus={(e) => e.currentTarget.select()}
                        autoFocus
                        className="field field-sm font-mono text-xs max-sm:text-base"
                      />
                      <p className="hint mt-1">Press {isMac ? "⌘C" : "Ctrl+C"} to copy.</p>
                    </div>
                  )}

                  {(link.selections.length > 0 || link.allow_selections) && (
                    <div className="mt-1">
                      {link.selections.length === 0 ? (
                        <p className="text-xs text-neutral-500">No picks yet</p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => togglePicks(link.id)}
                          aria-expanded={picksOpen}
                          className="inline-flex min-h-8 items-center text-xs text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black max-sm:min-h-10"
                        >
                          {link.selection_count} pick{link.selection_count === 1 ? "" : "s"}
                          {link.stale_selection_count > 0 && ` (${link.stale_selection_count} more no longer on the shortlist)`}
                          <span aria-hidden="true"> {picksOpen ? "▴" : "▾"}</span>
                        </button>
                      )}
                      {picksOpen && (
                        <ul className="mt-2 space-y-1.5 border-l-2 border-nice-border pl-3">
                          {[...current, ...link.selections.filter((p) => !p.on_shortlist)].map((p) => (
                            <li key={p.submission_id} className={`text-sm ${p.on_shortlist ? "" : "text-neutral-500"}`}>
                              <span className="flex items-center gap-1.5">
                                <span aria-hidden="true" className="text-red-500">♥</span>
                                <span className="font-medium">{nameOf(p.submission_id) ?? "Someone no longer on this casting"}</span>
                                {!p.on_shortlist && <span className="text-xs">· not on the shortlist</span>}
                              </span>
                              {p.note && <span className="mt-0.5 block whitespace-pre-line break-words text-neutral-600">“{p.note}”</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
