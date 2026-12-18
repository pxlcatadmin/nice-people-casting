"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Long legal text (the Code of Conduct and the Talent Agreement).
 *
 * On a phone it flows in the page, so it's read with the page's own scroll
 * instead of a small box inside it. From 640px up it sits in a box of the given
 * height, with a fade at the bottom until the end is reached, so it's clear
 * there's more to read. The box can be scrolled with the keyboard too.
 */
export function ReadingBox({
  label,
  maxHeightClass,
  className = "",
  children,
}: {
  /** Read out for the scrolling region, e.g. "Talent Agreement". */
  label: string;
  /** e.g. "sm:max-h-[45vh]". Only applies from 640px up. */
  maxHeightClass: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  // Only a box that actually scrolls (640px and up) needs to be a Tab stop.
  const [scrollable, setScrollable] = useState(false);

  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setScrollable(el.scrollHeight > el.clientHeight + 1);
    setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 8);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [check]);

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={check}
        role="region"
        aria-label={label}
        tabIndex={scrollable ? 0 : undefined}
        className={`sm:overflow-y-auto ${maxHeightClass} ${className}`}
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 hidden h-16 bg-gradient-to-t from-white to-transparent transition-opacity sm:block ${
          atEnd ? "opacity-0" : "opacity-100"
        }`}
      />
    </div>
  );
}
