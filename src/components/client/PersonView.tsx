"use client";

import { useEffect, useRef, useState } from "react";
import VideoEmbed, { videoShape } from "@/components/VideoEmbed";
import { experienceLabel } from "@/components/job/model";
import { useToastOffset } from "@/components/ui/useToastOffset";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { PhotoGallery } from "./PhotoGallery";
import { NoteField, type NoteStatus } from "./NoteField";
import { InlineNotice, type Notice } from "./InlineNotice";
import { ChevronLeftIcon, ChevronRightIcon, HeartIcon } from "./icons";
import { fullName, instagramLink, type ShortlistPerson } from "./types";

// YouTube and Vimeo tapes are usually wide: give them a 16:9 box rather than
// squeezing them into the default 9:16 (phone) frame.
const LANDSCAPE_FRAME = "aspect-video w-full";

/**
 * One person, full size. Two columns from tablet up (photo never taller than
 * the window), one on phones with previous / Select / next along the bottom.
 *
 * Keys: ← → people, Shift + ← → photos, S select, Esc back to everyone.
 *
 * A pick that didn't save says so in place (under Select, or in the phone
 * bar). Toasts sit above the phone bar while it shows.
 */
export function PersonView({
  person,
  index,
  total,
  onBack,
  onPrev,
  onNext,
  canPick,
  onTogglePick,
  bounce,
  onBounceEnd,
  note,
  picksCount,
  onOpenPicks,
  pickNotice,
}: {
  person: ShortlistPerson;
  index: number;
  total: number;
  onBack: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  canPick: boolean;
  onTogglePick: () => void;
  bounce: boolean;
  onBounceEnd: () => void;
  note: {
    value: string;
    status: NoteStatus;
    onChange: (text: string) => void;
    onCommit: () => void;
    onRetry: () => void;
  };
  picksCount: number;
  onOpenPicks: () => void;
  /** This person's pick didn't save: shown next to the Select button. */
  pickNotice: Notice | null;
}) {
  const name = fullName(person);
  const instagram = instagramLink(person.instagram || "");

  // Opening a person puts keyboard and screen reader focus on their name
  // (moving between people keeps focus where it is; the counter announces them).
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  // Latest callbacks for the key listener.
  const keys = useRef({ onBack, onPrev, onNext, onTogglePick, canPick });
  useEffect(() => {
    keys.current = { onBack, onPrev, onNext, onTogglePick, canPick };
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Never while typing a note (arrows move the caret, Escape leaves the
      // field) or while the picks sheet or full-screen photo is open.
      if (shouldIgnoreHotkey(e)) return;
      const k = keys.current;
      if (e.key === "Escape") {
        k.onBack();
      } else if (e.shiftKey) {
        return; // Shift + arrows are for photos.
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        k.onNext?.();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        k.onPrev?.();
      } else if ((e.key === "s" || e.key === "S") && k.canPick) {
        e.preventDefault();
        k.onTogglePick();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectLabel = person.selected ? "Selected" : "Select";
  const selectClass = person.selected ? "btn-primary" : "btn-secondary";
  const heart = (
    <HeartIcon
      filled={person.selected}
      onAnimationEnd={onBounceEnd}
      className={`size-4 ${person.selected ? "text-red-400" : ""} ${
        bounce && person.selected ? "motion-safe:animate-[heartBounce_0.3s_ease]" : ""
      }`}
    />
  );

  // Phones: toasts sit above the bar along the bottom.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useToastOffset(bar);

  const arrow =
    "grid size-11 place-items-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-nice-black disabled:pointer-events-none disabled:opacity-30";

  return (
    <div className="min-h-dvh bg-white">
      {/* Back, counter, picks and (tablet up) previous / next. */}
      <nav
        aria-label="People"
        className="sticky top-0 z-20 border-b border-nice-border bg-white/90 backdrop-blur-sm"
      >
        <span className="sr-only" aria-live="polite">
          {name}, {index + 1} of {total}
        </span>
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-2 sm:px-4">
          <button
            type="button"
            onClick={onBack}
            title="Back to everyone (Esc)"
            className="inline-flex h-11 items-center gap-1 rounded-full px-3 text-sm text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-nice-black"
          >
            <ChevronLeftIcon className="size-4" />
            Back
          </button>
          {/* Phones show who it is up here too: their name is below the photo. */}
          <p className="min-w-0 flex-1 text-center leading-tight" aria-hidden="true">
            <span className="block truncate text-sm font-medium text-nice-black md:hidden">{name}</span>
            <span className="block text-[13px] tabular-nums text-neutral-500">
              {index + 1} of {total}
            </span>
          </p>
          <div className="flex items-center gap-1">
            {canPick && (
              <button
                type="button"
                onClick={onOpenPicks}
                aria-haspopup="dialog"
                aria-label={`Review picks: ${picksCount}`}
                title="Review your picks"
                className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium tabular-nums text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-nice-black"
              >
                <HeartIcon filled={picksCount > 0} className={`size-4 ${picksCount > 0 ? "text-red-400" : ""}`} />
                {picksCount}
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrev?.()}
              disabled={!onPrev}
              aria-label="Previous person"
              title="Previous person (←)"
              className={`${arrow} hidden md:grid`}
            >
              <ChevronLeftIcon className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => onNext?.()}
              disabled={!onNext}
              aria-label="Next person"
              title="Next person (→)"
              className={`${arrow} hidden md:grid`}
            >
              <ChevronRightIcon className="size-5" />
            </button>
          </div>
        </div>
      </nav>

      <main
        id="main"
        className="mx-auto max-w-6xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 md:pb-12 md:pt-6"
      >
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
          {/* Photo column: 3:4, never taller than the window (minus header, padding and thumbnails). */}
          <div className="md:w-[min(55%,calc((100dvh-12rem)*0.75))] md:shrink-0">
            <PhotoGallery
              personId={person.id}
              photos={person.photos}
              name={name}
              initials={`${person.first_name[0] ?? ""}${person.last_name[0] ?? ""}`}
              onPrevPerson={onPrev}
              onNextPerson={onNext}
            />
          </div>

          <div className="min-w-0 space-y-6 md:sticky md:top-20 md:max-w-md md:flex-1">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold text-nice-black">
                  {name}
                </h1>
                {person.booked && <span className="badge badge-neutral">Booked</span>}
              </div>
              {instagram ? (
                <a
                  href={instagram.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="-my-2 inline-flex min-h-11 items-center text-sm text-neutral-500 underline-offset-2 [overflow-wrap:anywhere] hover:text-nice-black hover:underline"
                >
                  {instagram.label}
                </a>
              ) : (
                // The same room with no Instagram, so Select stays in one place from person to person.
                <span aria-hidden="true" className="-my-2 hidden min-h-11 md:block" />
              )}
            </div>

            {!canPick && <p className="hidden text-sm text-neutral-500 md:block">View only</p>}

            {canPick && (
              <div>
                {/* Phones have this in the bar along the bottom. */}
                <button
                  type="button"
                  onClick={onTogglePick}
                  aria-pressed={person.selected}
                  title={person.selected ? "Remove from your picks (S)" : "Add to your picks (S)"}
                  className={`btn btn-lg ${selectClass} hidden w-full md:inline-flex`}
                >
                  {heart}
                  {selectLabel}
                </button>
                <div aria-live="polite" className="hidden md:block">
                  {pickNotice && <InlineNotice notice={pickNotice} className="mt-2" />}
                </div>
                {person.selected && (
                  <NoteField
                    key={person.id}
                    id={person.id}
                    firstName={person.first_name}
                    value={note.value}
                    status={note.status}
                    onChange={note.onChange}
                    onCommit={note.onCommit}
                    onRetry={note.onRetry}
                    className="animate-fade-in md:mt-4"
                  />
                )}
              </div>
            )}

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {person.role && <Detail label="Role" value={person.role} />}
              {person.height_cm ? <Detail label="Height" value={`${person.height_cm}cm`} /> : null}
              {person.gender && <Detail label="Gender" value={person.gender} />}
              {person.hair_color && <Detail label="Hair" value={person.hair_color} />}
              {person.eye_color && <Detail label="Eyes" value={person.eye_color} />}
              {person.experience_level && person.experience_level !== "none" && (
                <Detail label="Experience" value={experienceLabel(person.experience_level)} />
              )}
            </dl>

            {person.experience_level && person.experience_level !== "none" && person.experience_notes && (
              <div className="text-sm">
                <p className="text-xs text-neutral-500">About their experience</p>
                <p className="mt-0.5 whitespace-pre-line text-neutral-700">{person.experience_notes}</p>
              </div>
            )}

            {person.self_tape_url && (
              <div className="text-sm">
                <p className="mb-2 text-xs text-neutral-500">Self tape</p>
                <VideoEmbed
                  url={person.self_tape_url}
                  frameClassName={videoShape(person.self_tape_url) === "landscape" ? LANDSCAPE_FRAME : undefined}
                />
              </div>
            )}

            <p className="hidden text-xs text-neutral-500 [@media(hover:hover)]:md:block">
              <Kbd>←</Kbd> <Kbd>→</Kbd> people · <Kbd>Shift</Kbd> + <Kbd>←</Kbd> <Kbd>→</Kbd> photos
              {canPick && (
                <>
                  {" "}· <Kbd>S</Kbd> select
                </>
              )}{" "}
              · <Kbd>Esc</Kbd> back
            </p>
          </div>
        </div>
      </main>

      {/* Phones: previous / Select / next within thumb reach. */}
      <div
        ref={setBar}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-nice-border bg-white/95 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm md:hidden"
      >
        <div aria-live="polite" className="mx-auto max-w-md text-center">
          {canPick && pickNotice && <InlineNotice notice={pickNotice} className="mb-2.5" />}
        </div>
        <div className="mx-auto flex max-w-md items-center gap-2">
          <button
            type="button"
            onClick={() => onPrev?.()}
            disabled={!onPrev}
            aria-label="Previous person"
            className={`${arrow} shrink-0 border border-nice-border`}
          >
            <ChevronLeftIcon className="size-5" />
          </button>
          {canPick ? (
            <button
              type="button"
              onClick={onTogglePick}
              aria-pressed={person.selected}
              className={`btn btn-lg ${selectClass} min-w-0 flex-1`}
            >
              {heart}
              {selectLabel}
            </button>
          ) : (
            <p className="flex-1 text-center text-sm text-neutral-500">View only</p>
          )}
          <button
            type="button"
            onClick={() => onNext?.()}
            disabled={!onNext}
            aria-label="Next person"
            className={`${arrow} shrink-0 border border-nice-border`}
          >
            <ChevronRightIcon className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-neutral-800">{value}</dd>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-nice-border px-1 font-sans text-xs text-neutral-600">{children}</kbd>
  );
}
