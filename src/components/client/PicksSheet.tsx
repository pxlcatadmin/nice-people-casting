"use client";

import { Modal } from "@/components/ui/Modal";
import { IconButton } from "@/components/ui/IconButton";
import { HeartIcon } from "./icons";
import { NoteField, type NoteStatus } from "./NoteField";
import { InlineNotice, type Notice } from "./InlineNotice";
import { fullName, instagramHandle, type ShortlistPerson } from "./types";

type Notes = {
  valueFor: (id: string, saved: string) => string;
  statusFor: (id: string) => NoteStatus;
  change: (id: string, text: string) => void;
  commit: (id: string) => void;
  retry: (id: string) => void;
};

/**
 * "Your picks": everyone the client has hearted, with their notes, in one
 * place to look over. A bottom sheet on phones.
 *
 * People un-hearted while it's open stay in the list (with an empty heart)
 * until it closes, so nothing jumps around and a mis-tap is easy to undo.
 * A pick that doesn't save says so on its own row.
 */
export function PicksSheet({
  open,
  onClose,
  people,
  pickedCount,
  notes,
  onTogglePick,
  onOpenPerson,
  onlyPicks,
  onShowOnlyPicks,
  pickNoticeFor,
  focusId,
}: {
  open: boolean;
  onClose: () => void;
  people: ShortlistPerson[];
  pickedCount: number;
  notes: Notes;
  onTogglePick: (id: string) => void;
  onOpenPerson: (id: string) => void;
  onlyPicks: boolean;
  onShowOnlyPicks: () => void;
  /** A person's pick didn't save: the message for their row. */
  pickNoticeFor: (id: string) => Notice | null;
  /** Whose row keyboard focus starts on (the first row if they're not listed). */
  focusId: string | null;
}) {
  const focusIndex = Math.max(0, people.findIndex((p) => p.id === focusId));
  return (
    <Modal
      open={open}
      onClose={onClose}
      // The page gives the sheet its own history entry (see openPicks in s/[token]/page.tsx).
      history={false}
      title={`Your picks (${pickedCount})`}
      description="Your picks save automatically and we can see them."
      footer={
        <>
          {!onlyPicks && pickedCount > 0 && (
            <button type="button" className="btn btn-secondary" onClick={onShowOnlyPicks}>
              Show only my picks
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={onClose}
            data-autofocus={people.length === 0 ? true : undefined}
          >
            Done
          </button>
        </>
      }
    >
      {people.length === 0 ? (
        <p className="py-6 text-center text-sm text-neutral-500">
          No picks yet. Tap the heart on anyone you like.
        </p>
      ) : (
        <ul className="-mx-5 divide-y divide-nice-border border-y border-nice-border sm:-mx-6">
          {people.map((p, i) => {
            const name = fullName(p);
            const meta = [p.height_cm ? `${p.height_cm}cm` : "", instagramHandle(p.instagram || "")]
              .filter(Boolean)
              .join(" · ");
            const pickNotice = pickNoticeFor(p.id);
            return (
              <li key={p.id} className="px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenPerson(p.id)}
                    // Focus lands here on open, not in a note (that would pop up the phone keyboard).
                    data-autofocus={i === focusIndex ? true : undefined}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
                    aria-label={`Open ${name}`}
                  >
                    {p.photos[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.photos[0]}
                        alt=""
                        className={`h-16 w-12 shrink-0 rounded-lg bg-nice-gray object-cover transition-opacity ${
                          p.selected ? "" : "opacity-50"
                        }`}
                      />
                    ) : (
                      <span className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg bg-nice-gray text-sm text-neutral-500">
                        {p.first_name[0]}
                        {p.last_name[0]}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-nice-black">{name}</span>
                      <span className="block truncate text-xs text-neutral-500">
                        {p.selected ? meta || "\u00a0" : "Removed from your picks"}
                      </span>
                    </span>
                  </button>
                  <IconButton
                    aria-label={`Select ${name}`}
                    aria-pressed={p.selected}
                    title={p.selected ? "Remove from your picks" : "Add back to your picks"}
                    onClick={() => onTogglePick(p.id)}
                    className="size-10"
                  >
                    <HeartIcon filled={p.selected} className={`size-5 ${p.selected ? "text-red-400" : "text-neutral-500"}`} />
                  </IconButton>
                </div>
                <div aria-live="polite">
                  {pickNotice && <InlineNotice notice={pickNotice} className="mt-2 pl-[3.75rem]" />}
                </div>
                {p.selected && (
                  <NoteField
                    idPrefix="picks-note"
                    id={p.id}
                    firstName={p.first_name}
                    value={notes.valueFor(p.id, p.selection_note)}
                    status={notes.statusFor(p.id)}
                    onChange={(text) => notes.change(p.id, text)}
                    onCommit={() => notes.commit(p.id)}
                    onRetry={() => notes.retry(p.id)}
                    className="mt-3"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
