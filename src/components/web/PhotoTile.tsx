"use client";

import type { DragEvent } from "react";
import { Menu } from "@/components/ui/Menu";
import { ChevronIcon, CrossIcon, DotsIcon, StarIcon } from "./icons";
import { MenuBack } from "./MenuBack";

const overlayBtn =
  "grid size-6 place-items-center rounded-md bg-nice-black/75 text-white hover:bg-nice-black focus-visible:outline-offset-1";

/**
 * One photo in a person's set.
 *
 * With a mouse, its controls sit in two corners so they never overlap on a
 * 72px tile: use as board photo and remove at the top right, earlier and later
 * at the bottom right. They show on hover or keyboard focus. On a touch screen
 * there is a single ⋯ button instead, opening the same actions as a list, so
 * nothing relies on hover and nothing is a 24px target.
 */
export function PhotoTile({
  src,
  index,
  count,
  personName,
  live,
  dropSide,
  onMoveEarlier,
  onMoveLater,
  onMakeFirst,
  onRemove,
  onView,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  src?: string;
  index: number;
  count: number;
  personName: string;
  /** Live people's first photo is their board photo; in Pending it is the cover they'll go live with. */
  live: boolean;
  dropSide: "before" | "after" | null;
  onMoveEarlier: () => void;
  onMoveLater: () => void;
  onMakeFirst: () => void;
  onRemove: () => void;
  /** See it full size. */
  onView: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const first = index === 0;
  const last = index === count - 1;
  const n = index + 1;
  const firstLabel = live ? "board" : "cover";
  const makeFirstLabel = live ? "Use as board photo" : "Use as cover photo";

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className="group/photo relative"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`${personName}, photo ${n} of ${count}`}
        loading="lazy"
        decoding="async"
        // a click (or tap) shows it full size; dragging still reorders
        role="button"
        tabIndex={0}
        aria-label={`View photo ${n} of ${personName}`}
        onClick={onView}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onView();
        }}
        className={`h-[100px] w-[72px] rounded-[4px] bg-neutral-100 object-cover pointer-fine:cursor-zoom-in ${
          first ? "ring-2 ring-nice-black ring-offset-1" : ""
        }`}
      />

      {/* where a dragged photo will land */}
      {dropSide && (
        <span
          aria-hidden
          className={`pointer-events-none absolute -inset-y-0.5 w-0.5 rounded-full bg-nice-black ${
            dropSide === "before" ? "-left-[4px]" : "-right-[4px]"
          }`}
        />
      )}

      {first && (
        <span
          title={live ? "Shown on the board at nicepeople.au" : "Shown on the board once they are live"}
          className="absolute bottom-1 left-1 rounded bg-nice-black/80 px-1 py-px text-[11px] font-medium leading-4 text-white transition-opacity pointer-fine:group-hover/photo:opacity-0 pointer-fine:group-focus-within/photo:opacity-0"
        >
          {firstLabel}
        </span>
      )}

      {/* mouse: two corners, shown on hover or focus */}
      <div className="absolute top-1 right-1 flex gap-0.5 pointer-coarse:hidden opacity-0 group-hover/photo:opacity-100 group-focus-within/photo:opacity-100 transition-opacity">
        {!first && (
          <button type="button" onClick={onMakeFirst} aria-label={`${makeFirstLabel}: photo ${n} of ${personName}`} title={makeFirstLabel} className={overlayBtn}>
            <StarIcon className="size-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove photo ${n} of ${personName}`}
          title="Remove photo"
          className={`${overlayBtn} hover:bg-red-600`}
        >
          <CrossIcon className="size-3.5" />
        </button>
      </div>
      <div className="absolute right-1 bottom-1 flex gap-0.5 pointer-coarse:hidden opacity-0 group-hover/photo:opacity-100 group-focus-within/photo:opacity-100 transition-opacity">
        {!first && (
          <button type="button" onClick={onMoveEarlier} aria-label={`Move photo ${n} of ${personName} earlier`} title="Move earlier" className={overlayBtn}>
            <ChevronIcon dir="left" className="size-3.5" />
          </button>
        )}
        {!last && (
          <button type="button" onClick={onMoveLater} aria-label={`Move photo ${n} of ${personName} later`} title="Move later" className={overlayBtn}>
            <ChevronIcon dir="right" className="size-3.5" />
          </button>
        )}
      </div>

      {/* touch: one button, one list */}
      <div className="absolute top-1 right-1 pointer-fine:hidden">
        <Menu
          label={`Photo ${n} of ${personName}`}
          trigger={(props) => (
            <>
              <MenuBack open={props["aria-expanded"]} triggerId={props.id} />
              <button
                {...props}
                aria-label={`Actions for photo ${n} of ${personName}`}
                className="relative grid size-7 place-items-center rounded-md bg-nice-black/70 text-white before:absolute before:-inset-1.5"
              >
                <DotsIcon className="size-4" />
              </button>
            </>
          )}
          items={[
            { label: makeFirstLabel, onSelect: onMakeFirst, disabled: first },
            { label: "Move earlier", onSelect: onMoveEarlier, disabled: first },
            { label: "Move later", onSelect: onMoveLater, disabled: last },
            "divider",
            { label: "Remove photo", onSelect: onRemove, danger: true },
          ]}
        />
      </div>
    </div>
  );
}
