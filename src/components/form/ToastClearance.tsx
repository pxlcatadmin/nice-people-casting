"use client";

import { useEffect, useState } from "react";
import { useToastOffset } from "@/components/ui/useToastOffset";

/** How far up from the bottom of the screen toasts reach: three stacked (the most shown) and the gap under them. */
const TOAST_BAND = 220;
/** Room between the toasts and the buttons: the same as between a toast and the screen's edge. */
const GAP = 16;

/**
 * Keeps toasts ("Photo removed · Undo") off the form's buttons. The buttons sit
 * in the page rather than in a fixed bar, so whenever they're near the bottom of
 * the screen the toasts sit just above them instead, and go back down once
 * they've scrolled away. Pass the element holding the buttons.
 */
export function ToastClearance({ target }: { target: HTMLElement | null }) {
  const [lift, setLift] = useState<number | null>(null);

  useEffect(() => {
    if (!target) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = target.getBoundingClientRect();
      const bottom = window.innerHeight;
      const near = box.height > 0 && box.top < bottom && box.bottom > bottom - TOAST_BAND;
      setLift(near ? Math.ceil(bottom - box.top + GAP) : null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Photos added or removed, or a message shown, move the buttons without a scroll.
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
    };
  }, [target]);

  useToastOffset(lift);
  return null;
}
