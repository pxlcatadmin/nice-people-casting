"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useOverlayHistory } from "@/components/ui/overlayHistory";
import { useEscapeLayer } from "@/components/ui/overlays";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "./icons";

/**
 * Full-screen photo viewer. Arrows or swipe move between photos. X, Escape,
 * a tap on the black around the photo, swiping down on a phone, or Back
 * (swiping back, Android's Back) close it, and only it: the person stays.
 * Pinch-zoom is the phone's own; a swipe made while zoomed in (or with two
 * fingers) pans instead of changing photo.
 */
export function PhotoViewer({
  photos,
  index,
  name,
  onIndex,
  onClose,
}: {
  photos: string[];
  index: number;
  name: string;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number; multi: boolean } | null>(null);
  const count = photos.length;

  // Latest values for the key listener.
  const latest = useRef({ index, count, onIndex });
  useEffect(() => {
    latest.current = { index, count, onIndex };
  });

  // Its own history entry (Back closes just this), and Escape in turn with any dialogs.
  useOverlayHistory(true, onClose);
  useEscapeLayer(true, onClose, () => panelRef.current);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = document.body;
    const saved = body.style.overflow;
    body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    function onKeyDown(e: KeyboardEvent) {
      const { index: i, count: n, onIndex: go } = latest.current;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (i > 0) go(i - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (i < n - 1) go(i + 1);
      } else if (e.key === "Tab" && panelRef.current) {
        // Keep Tab inside the viewer.
        const items = [...panelRef.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      body.style.overflow = saved;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const zoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${name}, photos`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black motion-safe:animate-[fadeImage_150ms_ease-out]"
      // A tap or click on the black around the photo closes it (not on the photo or a button).
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => {
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, multi: e.touches.length > 1 };
      }}
      onTouchMove={(e) => {
        if (touch.current && e.touches.length > 1) touch.current.multi = true;
      }}
      onTouchEnd={(e) => {
        const t = touch.current;
        touch.current = null;
        if (!t || t.multi || zoomed() || e.touches.length > 0) return;
        const dx = e.changedTouches[0].clientX - t.x;
        const dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0 && index < count - 1) onIndex(index + 1);
          if (dx > 0 && index > 0) onIndex(index - 1);
        } else if (dy > 100 && Math.abs(dy) > Math.abs(dx) * 1.5) {
          // Swipe down to close, like most phone photo viewers.
          onClose();
        }
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={index}
        src={photos[index]}
        alt={`${name}, photo ${index + 1} of ${count}`}
        className="max-h-full max-w-full select-none object-contain motion-safe:animate-[fadeImage_200ms_ease-out]"
        draggable={false}
      />

      <p
        aria-live="polite"
        className="absolute left-4 top-[calc(0.75rem+env(safe-area-inset-top))] rounded-full bg-black/50 px-3 py-1 text-xs tabular-nums text-white"
      >
        {index + 1} / {count}
      </p>
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close photos"
        title="Close (Esc)"
        className="absolute right-2 top-[calc(0.25rem+env(safe-area-inset-top))] grid size-11 place-items-center rounded-full text-white hover:bg-white/10"
      >
        <CloseIcon className="size-5" />
      </button>

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => onIndex(index - 1)}
            disabled={index === 0}
            aria-label="Previous photo"
            className="absolute left-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60 disabled:cursor-default disabled:opacity-0"
          >
            <ChevronLeftIcon className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            disabled={index === count - 1}
            aria-label="Next photo"
            className="absolute right-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60 disabled:cursor-default disabled:opacity-0"
          >
            <ChevronRightIcon className="size-5" />
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
