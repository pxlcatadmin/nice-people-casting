"use client";

import { PickBadge, type Pick } from "./ClientPicks";
import { NewDot } from "./NewDot";
import { StatusBadge } from "./StatusControls";
import { useMediaQuery } from "./useMediaQuery";
import { allPhotos, fullName, instagramHandle, shownPhotos, type Submission } from "./model";

/** Cards for the grid. The card opens the person; the box in the corner selects them. */
export function ApplicantGrid({
  list,
  selected,
  onToggle,
  onOpen,
  isNew,
  picksFor,
  flash = null,
}: {
  list: Submission[];
  selected: Set<string>;
  onToggle: (id: string, index: number, range: boolean) => void;
  onOpen: (index: number) => void;
  isNew: (s: Submission) => boolean;
  picksFor: (id: string) => Pick[] | undefined;
  /** The person you just came back from, outlined for a moment. */
  flash?: { id: string; phase: "on" | "fade" } | null;
}) {
  const selecting = selected.size > 0;
  // The top row loads first; every other card loads as it scrolls into view.
  const sm = useMediaQuery("(min-width: 640px)");
  const md = useMediaQuery("(min-width: 768px)");
  const lg = useMediaQuery("(min-width: 1024px)");
  const firstRow = lg ? 5 : md ? 4 : sm ? 3 : 2;
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-5">
      {list.map((s, idx) => {
        const name = fullName(s);
        const cover = shownPhotos(s)[0] ?? allPhotos(s)[0] ?? s.photos?.[0];
        const handle = instagramHandle(s.instagram);
        const isSelected = selected.has(s.id);
        const digis = (s.digis || []).length;
        const portfolio = (s.portfolio || []).length;
        return (
          <li key={s.id} data-card={s.id} className="group relative min-w-0">
            <button
              type="button"
              onClick={() => onOpen(idx)}
              className="flex w-full flex-col items-stretch justify-start rounded-xl text-left focus-visible:outline-offset-4"
            >
              <span
                className={`relative block aspect-[3/4] overflow-hidden rounded-xl bg-nice-gray ${
                  isSelected
                    ? "ring-2 ring-nice-black ring-offset-2"
                    : flash?.id === s.id
                      ? flash.phase === "on"
                        ? "ring-2 ring-neutral-400 ring-offset-2"
                        : "ring-0 ring-neutral-400 ring-offset-2 transition-shadow duration-1000"
                      : ""
                }`}
              >
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cover}
                    alt=""
                    loading={idx < firstRow ? "eager" : "lazy"}
                    fetchPriority={idx < firstRow ? "high" : "auto"}
                    decoding="async"
                    className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center text-3xl font-light text-neutral-400">
                    {s.first_name[0]}
                    {s.last_name[0]}
                  </span>
                )}
                {s.status !== "new" && (
                  <span className="absolute right-2 top-2">
                    <StatusBadge status={s.status} className="shadow-sm" />
                  </span>
                )}
                <PickBadge picks={picksFor(s.id)} compact className="absolute bottom-2 left-2 shadow-sm" />
              </span>
              <span className="mt-2 flex min-w-0 items-center gap-1.5 text-sm font-medium text-nice-black">
                {isNew(s) && <NewDot />}
                <span className="truncate">{name}</span>
              </span>
              <span className="mt-0.5 block truncate text-xs text-neutral-500">
                {[s.height_cm ? `${s.height_cm}cm` : null, handle ? `@${handle}` : null].filter(Boolean).join(" · ") || " "}
              </span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                {digis} digi{digis === 1 ? "" : "s"} · {portfolio} portfolio
              </span>
            </button>
            {/* Outside the card button (a checkbox can't live inside a button). Always
                there on touch screens; on a mouse it shows on hover or once you're selecting. */}
            <label
              className={`absolute left-0 top-0 flex size-11 cursor-pointer items-start justify-start p-2 transition-opacity ${
                selecting || isSelected
                  ? "opacity-100"
                  : "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100"
              }`}
            >
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => {}}
                onClick={(e) => onToggle(s.id, idx, e.shiftKey)}
                aria-label={`Select ${name}`}
                className="size-5 cursor-pointer rounded accent-black shadow-sm"
              />
            </label>
          </li>
        );
      })}
    </ul>
  );
}
