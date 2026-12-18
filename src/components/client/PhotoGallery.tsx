"use client";

import { useEffect, useRef, useState } from "react";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { PhotoViewer } from "./PhotoViewer";

/**
 * One person's photos: the current one big, thumbnails under it. Swipe, the arrows or Shift + ← → change
 * photo; tapping the photo opens it full screen.
 *
 * Key it by person, so a new person starts on their first photo.
 */
export function PhotoGallery({
  photos,
  name,
  initials,
}: {
  photos: string[];
  name: string;
  initials: string;
}) {
  const [index, setIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const touch = useRef<{ x: number; y: number; multi: boolean } | null>(null);
  const count = photos.length;

  // Shift + ← → for photos (plain arrows move between people).
  useEffect(() => {
    if (count < 2) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!e.shiftKey || shouldIgnoreHotkey(e)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setIndex((i) => Math.min(count - 1, i + 1));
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
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) setIndex((i) => Math.min(count - 1, i + 1));
            else setIndex((i) => Math.max(0, i - 1));
          }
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
          key={photo}
          src={photo}
          alt={`${name}, photo ${index + 1} of ${count}`}
          className="relative h-full w-full object-contain animate-fade-image"
        />

        {/* Tap the photo to see it full screen. */}
        <button
          type="button"
          onClick={() => setViewerOpen(true)}
          aria-label={`View photo ${index + 1} of ${count} full screen`}
          className="absolute inset-0 cursor-zoom-in"
        />

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              disabled={index === 0}
              aria-label="Previous photo"
              title="Previous photo (Shift + ←)"
              className="absolute left-1 top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full disabled:invisible sm:left-2"
            >
              <span className="grid size-9 place-items-center rounded-full bg-black/30 text-white transition-colors hover:bg-black/50 sm:size-10">
                <ChevronLeftIcon className="size-5" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(count - 1, i + 1))}
              disabled={index === count - 1}
              aria-label="Next photo"
              title="Next photo (Shift + →)"
              className="absolute right-1 top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full disabled:invisible sm:right-2"
            >
              <span className="grid size-9 place-items-center rounded-full bg-black/30 text-white transition-colors hover:bg-black/50 sm:size-10">
                <ChevronRightIcon className="size-5" />
              </span>
            </button>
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
