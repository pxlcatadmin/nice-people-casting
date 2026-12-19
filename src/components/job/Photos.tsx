"use client";

import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { loadPhoto, photoReady } from "./photoLoader";

function Chevron({ dir, className = "size-5" }: { dir: "left" | "right"; className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d={dir === "left" ? "M15 19l-7-7 7-7" : "M9 5l7 7-7 7"}
      />
    </svg>
  );
}

function OpenIcon() {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
    </svg>
  );
}

/**
 * The big photo. Fixed 3:4 box on phones (so the arrows don't jump between
 * shots); fills the column on desktop.
 *
 * Never a blank box between people: the photo on screen stays until the next
 * one has downloaded and decoded, then swaps (with a short fade). If that takes
 * more than a moment, the old photo dims and the counter shows a spinner.
 * `paused` (an arrow key held down to skim) fetches nothing new: only photos
 * already loaded show, and the one you stop on loads when you let go.
 */
export function PhotoViewer({
  name,
  photos,
  index,
  onIndex,
  hiddenCount,
  onRestoreAll,
  onTouchStart,
  onTouchEnd,
  paused = false,
  onShown,
  onPrevPerson,
  onNextPerson,
  announce = false,
}: {
  name: string;
  photos: string[];
  index: number;
  onIndex: (i: number) => void;
  hiddenCount: number;
  onRestoreAll: () => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  paused?: boolean;
  /** A photo is on screen (loaded and painted). */
  onShown?: (src: string) => void;
  /** Past the first or last photo: the person before or after (none at the ends of the list). */
  onPrevPerson?: () => void;
  onNextPerson?: () => void;
  /** Just moved here from the last photo of the person before (or the first of the one after): the counter says who. */
  announce?: boolean;
}) {
  const want: string | undefined = photos[index];
  // The last photo that finished loading here. Until the one you want can paint
  // straight away, that one stays up. The very first photo loads in place.
  const [shown, setShown] = useState<string | null>(null);
  const display = want && (shown === null || photoReady(want)) ? want : shown;
  const pending = !!want && shown !== want;
  const stale = !!want && display !== want;

  useEffect(() => {
    if (!want || !stale || paused) return;
    let live = true;
    loadPhoto(want, "high").then(() => {
      if (live) setShown(want);
    });
    return () => {
      live = false;
    };
  }, [want, stale, paused]);

  // Only if it takes a while: dim the old photo and spin in the counter.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSlow(true), 300);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [pending, want]);

  // The photo before stays underneath while the new one fades in.
  const [layers, setLayers] = useState<{ top: string | null; under: string | null }>({ top: display, under: null });
  if (display !== layers.top) setLayers({ top: display, under: layers.top });

  const latestOnShown = useRef(onShown);
  useEffect(() => {
    latestOnShown.current = onShown;
  });
  const loaded = (src: string) => {
    setShown(src);
    latestOnShown.current?.(src);
  };

  if (photos.length === 0) {
    return (
      <div className="flex aspect-[3/4] flex-col items-center justify-center gap-3 rounded-xl bg-nice-gray px-6 text-center lg:aspect-auto lg:min-h-0 lg:flex-1">
        {hiddenCount > 0 ? (
          <>
            <p className="text-sm text-neutral-600">All photos are hidden from the client.</p>
            <button type="button" onClick={onRestoreAll} className="btn btn-secondary btn-sm">
              {hiddenCount === 1 ? "Restore photo" : "Restore all photos"}
            </button>
          </>
        ) : (
          <p className="text-sm text-neutral-500">No photos uploaded</p>
        )}
      </div>
    );
  }

  const arrow =
    "absolute top-1/2 -translate-y-1/2 flex size-10 items-center justify-center rounded-full bg-black/40 text-white transition-opacity hover:bg-black/60 disabled:pointer-events-none disabled:opacity-0";
  // On a phone it's the same round arrow as between photos, so it doesn't sit
  // across the face (the counter says who you've moved to); on a computer it
  // says where it goes.
  const personArrow =
    "absolute top-1/2 -translate-y-1/2 flex size-10 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60 lg:w-auto lg:gap-1 lg:text-sm lg:font-medium lg:whitespace-nowrap";
  return (
    <div
      data-viewer=""
      aria-busy={pending || undefined}
      className="group relative aspect-[3/4] overflow-hidden rounded-xl bg-nice-gray max-lg:max-h-[max(16rem,calc(100svh-15rem))] lg:aspect-auto lg:min-h-0 lg:flex-1"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {layers.under && layers.under !== display && (
        // eslint-disable-next-line @next/next/no-img-element -- storage URLs, sized by the box
        <img src={layers.under} alt="" aria-hidden="true" decoding="async" className="absolute inset-0 h-full w-full object-contain" />
      )}
      {display && (
        // eslint-disable-next-line @next/next/no-img-element -- storage URLs, sized by the box
        <img
          key={display}
          src={display}
          alt={stale ? "" : `${name}, photo ${index + 1} of ${photos.length}`}
          fetchPriority="high"
          decoding="async"
          onLoad={() => loaded(display)}
          onError={() => loaded(display)}
          onAnimationEnd={() => setLayers((l) => (l.top === display ? { ...l, under: null } : l))}
          className={`animate-fade-image relative h-full w-full object-contain transition-opacity duration-200 ${
            stale && slow ? "opacity-60" : ""
          }`}
        />
      )}
      {/* Past the first or last photo, the arrow moves to the person before or after. */}
      {index === 0 && onPrevPerson ? (
        <button type="button" onClick={onPrevPerson} aria-label="Previous person" className={`${personArrow} left-3 lg:pl-2 lg:pr-3`}>
          <Chevron dir="left" className="size-5 lg:size-4" />
          <span className="max-lg:hidden">Previous person</span>
        </button>
      ) : (
        photos.length > 1 && (
          <button type="button" onClick={() => onIndex(index - 1)} disabled={index === 0} aria-label="Previous photo" className={`${arrow} left-3`}>
            <Chevron dir="left" />
          </button>
        )
      )}
      {index === photos.length - 1 && onNextPerson ? (
        <button type="button" onClick={onNextPerson} aria-label="Next person" className={`${personArrow} right-3 lg:pl-3 lg:pr-2`}>
          <span className="max-lg:hidden">Next person</span>
          <Chevron dir="right" className="size-5 lg:size-4" />
        </button>
      ) : (
        photos.length > 1 && (
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            disabled={index === photos.length - 1}
            aria-label="Next photo"
            className={`${arrow} right-3`}
          >
            <Chevron dir="right" />
          </button>
        )
      )}
      <span className="absolute bottom-3 left-3 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-xs tabular-nums text-white">
        {pending && slow && <Spinner label="Loading photo" />}
        {announce && <span className="truncate font-medium">{name} ·</span>}
        <span className="shrink-0">
          {index + 1} / {photos.length}
        </span>
      </span>
      <a
        href={want}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open original photo in a new tab"
        title="Open original"
        className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
      >
        <OpenIcon />
      </a>
    </div>
  );
}

export type Upload = { count: number; progress: number };

/**
 * The thumbnails, in the order the client sees them. Click one to see it
 * big; the selected one gets actions (make first, move, hide). Drag to
 * reorder with a mouse.
 */
export function PhotoStrip({
  photos,
  hidden,
  index,
  isRegistration,
  onSelect,
  onMove,
  onHide,
  onRestore,
  hiddenOpen,
  onToggleHidden,
  onAdd,
  upload,
  error,
  loadThumbs = true,
}: {
  photos: string[];
  hidden: string[];
  index: number;
  isRegistration: boolean;
  onSelect: (i: number) => void;
  onMove: (from: number, to: number) => void;
  onHide: (url: string) => void;
  onRestore: (url: string) => void;
  hiddenOpen: boolean;
  onToggleHidden: () => void;
  onAdd: (files: FileList) => void;
  upload: Upload | null;
  error: string;
  /** False until the big photo is up, so the thumbnails don't hold it up. */
  loadThumbs?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const dragFrom = useRef<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  // Leaving this person: stop any thumbnails still downloading. (Only once the
  // strip has really left the page; a dev-mode remount keeps it.)
  useEffect(() => {
    const el = stripRef.current;
    return () => {
      window.setTimeout(() => {
        if (el && !el.isConnected) el.querySelectorAll("img").forEach((img) => img.removeAttribute("src"));
      });
    };
  }, []);

  // Show the fades and the ‹ › buttons only when there's more to scroll to.
  // Thumbnails have no width until their image arrives, and that doesn't
  // resize the strip itself, so also watch each thumbnail and every image load.
  const photoKey = photos.join("\n");
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    update();
    const frame = requestAnimationFrame(update);
    el.addEventListener("scroll", update, { passive: true });
    // load and error don't bubble, but they can be caught on the way down.
    el.addEventListener("load", update, true);
    el.addEventListener("error", update, true);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach((child) => ro.observe(child));
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", update);
      el.removeEventListener("load", update, true);
      el.removeEventListener("error", update, true);
      ro.disconnect();
    };
  }, [photoKey, upload?.count]);

  // Keep the selected thumbnail in view. Scrolls the strip only: scrollIntoView
  // would also scroll the page.
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>(`[data-thumb="${index}"]`);
    if (!strip || !el) return;
    const left = el.offsetLeft - strip.offsetLeft;
    const right = left + el.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollTo({ left: left - 8, behavior: "smooth" });
    else if (right > strip.scrollLeft + strip.clientWidth)
      strip.scrollTo({ left: right - strip.clientWidth + 8, behavior: "smooth" });
  }, [index]);

  const scrollBy = (dir: -1 | 1) => {
    const el = stripRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  const selected = photos[index];
  const action = "btn btn-ghost btn-sm h-8 px-2.5 text-xs max-sm:h-10";

  return (
    // data-toast-above: on the desktop slideshow this sits along the bottom of
    // the screen, and the job page lifts toasts above it so they never cover
    // its buttons.
    <div className="shrink-0" data-toast-above="">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className="text-xs text-neutral-500">
          {isRegistration
            ? `${photos.length} photo${photos.length === 1 ? "" : "s"}`
            : `Client sees ${photos.length} photo${photos.length === 1 ? "" : "s"}`}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {hidden.length > 0 && (
            <button type="button" onClick={onToggleHidden} aria-expanded={hiddenOpen} className={action}>
              Hidden ({hidden.length}) <span aria-hidden="true">{hiddenOpen ? "▴" : "▾"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!!upload}
            className={`${action} font-medium text-nice-black`}
          >
            + Add photos
          </button>
        </div>
      </div>

      {upload && (
        <div className="mb-2" role="status">
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <Spinner />
            Uploading {upload.count} photo{upload.count === 1 ? "" : "s"}…
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-100">
            <div className="h-full bg-nice-black transition-[width]" style={{ width: `${Math.round(upload.progress * 100)}%` }} />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-1.5 text-xs text-red-600">
          {error}
        </p>
      )}

      {photos.length === 0 && !upload ? (
        <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-nice-border text-xs text-neutral-500">
          {isRegistration ? "No photos" : "No photos shown to the client"}
        </div>
      ) : (
        <div className="relative">
          <div
            ref={stripRef}
            // p-1 / -m-1: room for the selected ring, which overflow would clip.
            className="-m-1 flex gap-2 overflow-x-auto p-1 pb-2 [scrollbar-width:thin]"
            aria-label="Photos"
          >
            {photos.map((photo, i) => (
              <button
                key={photo}
                type="button"
                data-thumb={i}
                draggable
                onDragStart={(e) => {
                  dragFrom.current = i;
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (dragFrom.current === null) return;
                  e.preventDefault();
                  setDropAt(i);
                }}
                onDragLeave={() => setDropAt((d) => (d === i ? null : d))}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = dragFrom.current;
                  dragFrom.current = null;
                  setDropAt(null);
                  if (from !== null && from !== i) onMove(from, i);
                }}
                onDragEnd={() => {
                  dragFrom.current = null;
                  setDropAt(null);
                }}
                onClick={() => onSelect(i)}
                aria-label={`Photo ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                className={`relative h-24 shrink-0 overflow-hidden rounded-lg bg-nice-gray outline-offset-2 ${
                  i === index ? "ring-2 ring-nice-black ring-offset-2" : "opacity-90 hover:opacity-100"
                } ${dropAt === i ? "ring-2 ring-neutral-400 ring-offset-2" : ""}`}
              >
                {loadThumbs ? (
                  // eslint-disable-next-line @next/next/no-img-element -- storage URLs
                  <img src={photo} alt="" draggable={false} decoding="async" fetchPriority="low" className="h-24 w-auto object-contain" />
                ) : (
                  <span aria-hidden="true" className="block h-24 w-[72px]" />
                )}
                <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-xs text-white tabular-nums">
                  {i + 1}
                </span>
              </button>
            ))}
            {upload &&
              Array.from({ length: upload.count }, (_, i) => (
                <div key={`up-${i}`} className="skeleton h-24 w-[72px] shrink-0" aria-hidden="true" />
              ))}
          </div>
          {edges.left && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 bottom-2 w-10 bg-gradient-to-r from-white" />
              <button
                type="button"
                onClick={() => scrollBy(-1)}
                aria-label="Scroll photos left"
                className="absolute left-1 top-[calc(50%-4px)] hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-nice-border bg-white text-nice-black shadow-sm [@media(hover:hover)]:flex"
              >
                <Chevron dir="left" className="size-4" />
              </button>
            </>
          )}
          {edges.right && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 bottom-2 w-10 bg-gradient-to-l from-white" />
              <button
                type="button"
                onClick={() => scrollBy(1)}
                aria-label="Scroll photos right"
                className="absolute right-1 top-[calc(50%-4px)] hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-nice-border bg-white text-nice-black shadow-sm [@media(hover:hover)]:flex"
              >
                <Chevron dir="right" className="size-4" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Actions for the selected photo. Big enough to tap on a phone. */}
      {selected && (
        <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label={`Photo ${index + 1}`}>
          <span className="mr-1 text-xs text-neutral-500 tabular-nums">Photo {index + 1}:</span>
          <button type="button" onClick={() => onMove(index, 0)} disabled={index === 0} className={action}>
            Make first
          </button>
          <button
            type="button"
            onClick={() => onMove(index, index - 1)}
            disabled={index === 0}
            className={`${action} max-sm:min-w-10`}
            aria-label="Move earlier"
          >
            ←<span className="max-sm:hidden"> Earlier</span>
          </button>
          <button
            type="button"
            onClick={() => onMove(index, index + 1)}
            disabled={index === photos.length - 1}
            className={`${action} max-sm:min-w-10`}
            aria-label="Move later"
          >
            <span className="max-sm:hidden">Later </span>→
          </button>
          <button type="button" onClick={() => onHide(selected)} className={`${action} text-neutral-600 hover:text-red-600`}>
            Hide{!isRegistration && <span className="max-sm:hidden"> from client</span>}
          </button>
        </div>
      )}

      {hiddenOpen && hidden.length > 0 && (
        <div className="mt-2">
          <p className="mb-1.5 text-xs text-neutral-500">
            {isRegistration ? "Hidden photos" : "Hidden from the client"}
          </p>
          <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:thin]">
            {hidden.map((photo) => (
              <div key={photo} className="relative h-20 shrink-0 overflow-hidden rounded-lg bg-nice-gray">
                {/* eslint-disable-next-line @next/next/no-img-element -- storage URLs */}
                <img src={photo} alt="" className="h-20 w-auto object-contain opacity-40" />
                <button
                  type="button"
                  onClick={() => onRestore(photo)}
                  className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-medium text-white"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onAdd(e.target.files);
          e.target.value = "";
        }}
        className="hidden"
      />
    </div>
  );
}
