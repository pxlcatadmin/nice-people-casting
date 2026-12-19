"use client";

import { HeartIcon } from "./icons";
import { fullName, instagramHandle, type ShortlistPerson } from "./types";

/**
 * One person in the client's grid. The whole card opens them; the heart picks
 * them. Both are real buttons, so it all works from the keyboard too.
 */
export function PersonCard({
  person,
  canPick,
  bounce,
  onOpen,
  onTogglePick,
  onBounceEnd,
  index,
  intro,
}: {
  person: ShortlistPerson;
  canPick: boolean;
  /** Play the little heart bounce (just picked). */
  bounce: boolean;
  onOpen: () => void;
  onTogglePick: () => void;
  onBounceEnd: () => void;
  /** Position in the grid, for the staggered fade-in. */
  index: number;
  /** Fade in, one after another: only when the grid first shows, not on coming back to it. */
  intro: boolean;
}) {
  const name = fullName(person);
  const meta = [person.height_cm ? `${person.height_cm}cm` : "", instagramHandle(person.instagram || "")]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="group relative">
      <div
        className={`relative aspect-[3/4] overflow-hidden rounded-xl bg-nice-gray sm:rounded-2xl ${
          intro ? "motion-safe:animate-[staggerIn_0.4s_ease-out_both]" : ""
        }`}
        style={intro ? { animationDelay: `${Math.min(index, 12) * 50}ms` } : undefined}
      >
        {person.photos[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={person.photos[0]}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-4xl font-light text-neutral-400">
            {person.first_name[0]}
            {person.last_name[0]}
          </div>
        )}
        {person.booked && (
          <span className="badge absolute left-2 top-2 bg-white/90 text-nice-black shadow-sm">Booked</span>
        )}
      </div>

      <div className="mt-2.5 px-0.5">
        <p className="truncate text-sm font-medium text-nice-black">{name}</p>
        {/* Always one line tall, so cards without height or Instagram still line up. */}
        <p className="mt-0.5 min-h-4 truncate text-xs text-neutral-500">{meta}</p>
      </div>

      {/* Covers the whole card: photo and name open the person. */}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${name}`}
        // Focus comes back here when their person view closes.
        data-open-id={person.id}
        className="absolute inset-0 rounded-xl sm:rounded-2xl"
      />

      {canPick && (
        <button
          type="button"
          onClick={onTogglePick}
          aria-pressed={person.selected}
          aria-label={`Select ${name}`}
          title={person.selected ? "Remove from your picks" : "Add to your picks"}
          // Keyboard focus moves here after Undo, or when a card before it leaves "Your picks".
          data-pick-id={person.id}
          // Over the bottom-right of the photo (the caption under it is 3rem tall).
          // 44px to tap, 36-40px to see.
          className="group/heart absolute bottom-[3.25rem] right-1 z-10 grid size-11 place-items-center rounded-full sm:bottom-[3.5rem] sm:right-2 sm:size-12"
        >
          <span className="grid size-9 place-items-center rounded-full bg-black/30 backdrop-blur-sm transition-colors group-hover/heart:bg-black/50 sm:size-10">
            <HeartIcon
              filled={person.selected}
              onAnimationEnd={onBounceEnd}
              className={`size-5 transition-colors ${person.selected ? "text-red-400" : "text-white"} ${
                bounce && person.selected ? "motion-safe:animate-[heartBounce_0.3s_ease]" : ""
              }`}
            />
          </span>
        </button>
      )}
    </li>
  );
}
