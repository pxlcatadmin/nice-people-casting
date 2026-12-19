"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { PhotoViewer } from "./PhotoViewer";

/**
 * One person's photos: the current one big, thumbnails under it. Swipe, the arrows or Shift + ← → change
 * photo; tapping the photo opens it full screen.
 *
 * Past the last photo (a swipe, or the arrow, which then says "Next person")
 * goes on to the next person, and before the first back to the previous one;
 * the new face slides in from that side so it's clear the person changed.
 *
 * A new person starts on their first photo. The big photo is the same image
 * from one person to the next, so the face on screen stays until the next one
 * has loaded and then swaps straight in: no blank frame, no fade each time.
 */
export function PhotoGallery({
  personId,
  photos,
  name,
  initials,
  onPrevPerson,
  onNextPerson,
}: {
  personId: string;
  photos: string[];
  name: string;
  initials: string;
  onPrevPerson: (() => void) | null;
  onNextPerson: (() => void) | null;
}) {
  // Which photo, for whom: another person starts again at their first.
  const [at, setAt] = useState({ personId, index: 0 });
  if (at.personId !== personId) setAt({ personId, index: 0 });
  const index = at.personId === personId ? at.index : 0;
  const setIndex = (next: number | ((i: number) => number)) =>
    setAt((prev) => {
      const current = prev.personId === personId ? prev.index : 0;
      return { personId, index: typeof next === "function" ? next(current) : next };
    });
  const [viewerOpen, setViewerOpen] = useState(false);
  const touch = useRef<{ x: number; y: number; multi: boolean } | null>(null);
  const count = photos.length;

  // One photo back or on (for the key listener, which outlives a person).
  const latest = useRef({ personId, count });
  useEffect(() => {
    latest.current = { personId, count };
  });
  const step = (by: number) =>
    setAt((prev) => {
      const { personId: id, count: n } = latest.current;
      const current = prev.personId === id ? prev.index : 0;
      return { personId: id, index: Math.min(n - 1, Math.max(0, current + by)) };
    });

  // Past either end of the photos: on to the next (or previous) person, with
  // the face sliding in from that side. Not when people are flicked through
  // quickly, or with reduced motion: then it just swaps.
  const slide = useRef<{ from: 1 | -1; at: number } | null>(null);
  const lastSlide = useRef(0);
  const mainPhoto = useRef<HTMLImageElement>(null);
  const toPerson = (by: 1 | -1) => {
    const go = by > 0 ? onNextPerson : onPrevPerson;
    if (!go) return;
    slide.current = { from: by, at: performance.now() };
    go();
  };
  useLayoutEffect(() => {
    const s = slide.current;
    slide.current = null;
    const img = mainPhoto.current;
    if (!s || !img || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const quick = s.at - lastSlide.current < 400;
    lastSlide.current = s.at;
    if (quick) return;
    const run = () =>
      img.animate(
        [
          { transform: `translateX(${s.from * 40}px)`, opacity: 0.3 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    // The old face stays until the new one has loaded: slide in the new one
    // (unless it has been moved on from by then).
    const src = img.src;
    if (img.complete) run();
    else img.addEventListener("load", () => img.src === src && run(), { once: true });
  }, [personId]);

  // Shift + ← → for photos (plain arrows move between people).
  useEffect(() => {
    if (count < 2) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!e.shiftKey || shouldIgnoreHotkey(e)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [count]);

  // 3:4 and as wide as its column. The column (see PersonView) keeps it no
  // taller than the window on desktop.
  const frame = "relative w-full overflow-hidden rounded-2xl bg-nice-gray aspect-[3/4]";

  if (count === 0) {
    return (
      <div className={`${frame} flex items-center justify-center text-4xl font-light text-neutral-400`}>
        <span aria-hidden="true">{initials}</span>
      </div>
    );
  }

  const photo = photos[Math.min(index, count - 1)];
  const edge = "absolute top-1/2 z-10 grid min-h-11 min-w-11 -translate-y-1/2 place-items-center rounded-full";
  const round =
    "grid size-9 place-items-center rounded-full bg-black/30 text-white transition-colors hover:bg-black/50 sm:size-10";
  const pill =
    "inline-flex h-9 items-center gap-1 rounded-full bg-black/40 px-3 text-xs font-medium text-white transition-colors hover:bg-black/60 sm:h-10";

  return (
    <div>
      <div
        className={frame}
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, multi: e.touches.length > 1 };
        }}
        onTouchMove={(e) => {
          if (touch.current && e.touches.length > 1) touch.current.multi = true;
        }}
        onTouchEnd={(e) => {
          const t = touch.current;
          touch.current = null;
          if (!t || t.multi || e.touches.length > 0) return;
          const dx = e.changedTouches[0].clientX - t.x;
          const dy = e.changedTouches[0].clientY - t.y;
          if (Math.abs(dx) <= 50 || Math.abs(dx) <= Math.abs(dy)) return;
          if (dx < 0) {
            if (index < count - 1) step(1);
            else toPerson(1);
          } else if (index > 0) step(-1);
          else toPerson(-1);
        }}
      >
        {/* The same photo, blurred, fills the space around a photo that isn't 3:4. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={mainPhoto}
          src={photo}
          alt={`${name}, photo ${index + 1} of ${count}`}
          className="relative h-full w-full object-contain"
        />

        {/* Tap the photo to see it full screen. */}
        <button
          type="button"
          onClick={() => setViewerOpen(true)}
          aria-label={`View photo ${index + 1} of ${count} full screen`}
          className="absolute inset-0 cursor-zoom-in"
        />

        {/* A photo back or on; at either end, the person before or after. */}
        {index > 0 ? (
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous photo"
            title="Previous photo (Shift + ←)"
            className={`${edge} left-1 sm:left-2`}
          >
            <span className={round}>
              <ChevronLeftIcon className="size-5" />
            </span>
          </button>
        ) : (
          onPrevPerson && (
            <button
              type="button"
              onClick={() => toPerson(-1)}
              title="Previous person (←)"
              className={`${edge} left-1 sm:left-2`}
            >
              <span className={pill}>
                <ChevronLeftIcon className="-ml-1 size-4" />
                Previous person
              </span>
            </button>
          )
        )}
        {index < count - 1 ? (
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next photo"
            title="Next photo (Shift + →)"
            className={`${edge} right-1 sm:right-2`}
          >
            <span className={round}>
              <ChevronRightIcon className="size-5" />
            </span>
          </button>
        ) : (
          onNextPerson && (
            <button
              type="button"
              onClick={() => toPerson(1)}
              title="Next person (→)"
              className={`${edge} right-1 sm:right-2`}
            >
              <span className={pill}>
                Next person
                <ChevronRightIcon className="-mr-1 size-4" />
              </span>
            </button>
          )
        )}

        {count > 1 && (
          <>
            <p
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-3 py-1 text-xs tabular-nums text-white"
            >
              {index + 1} / {count}
            </p>
          </>
        )}
      </div>

      {count > 1 && (
        <ul className="mt-3 flex gap-2 overflow-x-auto hide-scrollbar">
          {photos.map((src, i) => (
            <li key={i} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Photo ${i + 1} of ${count}`}
                aria-current={i === index ? "true" : undefined}
                className={`block size-14 overflow-hidden rounded-lg border-2 transition-colors ${
                  i === index ? "border-nice-black" : "border-transparent hover:border-neutral-300"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {viewerOpen && (
        <PhotoViewer
          photos={photos}
          index={index}
          name={name}
          onIndex={setIndex}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </div>
  );
}
