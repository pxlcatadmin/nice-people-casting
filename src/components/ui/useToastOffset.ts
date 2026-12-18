"use client";

import { useEffect } from "react";

/** Room between a toast and the bar under it: the same as between a toast and the screen's edge. */
const GAP = 16;

/* Every bar asking for room right now. Toasts sit above the tallest. */
const claims = new Map<symbol, string>();

function apply() {
  const values = [...claims.values()];
  const root = document.documentElement.style;
  if (values.length === 0) root.removeProperty("--toast-offset");
  else root.setProperty("--toast-offset", values.length === 1 ? values[0] : `max(${values.join(", ")})`);
}

/**
 * Lifts the toasts while a bar is fixed along the bottom of the screen, so a
 * toast never covers its buttons. Pass the bar itself and the toasts sit just
 * above it, following its height, and go back down while it's hidden (a phone
 * bar on a computer). Or pass a distance in px (the phone's safe area is added).
 * null, or unmounting, puts them back.
 *
 *   const [bar, setBar] = useState<HTMLDivElement | null>(null);
 *   useToastOffset(bar);
 *   return <div ref={setBar} className="fixed inset-x-0 bottom-0 ...">...</div>;
 */
export function useToastOffset(target: HTMLElement | number | null) {
  useEffect(() => {
    if (target === null) return;
    const key = Symbol("toast-offset");
    const set = (value: string | null) => {
      if (value === null) claims.delete(key);
      else claims.set(key, value);
      apply();
    };

    if (typeof target === "number") {
      set(`calc(${target}px + env(safe-area-inset-bottom))`);
      return () => set(null);
    }

    const measure = () => {
      if (!target.isConnected || target.getClientRects().length === 0) {
        set(null);
        return;
      }
      // Its height plus how far it sits off the bottom: that already includes
      // the phone's safe area when the bar pads for it.
      const bottom = parseFloat(getComputedStyle(target).bottom) || 0;
      set(`${Math.ceil(target.offsetHeight + bottom + GAP)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      set(null);
    };
  }, [target]);
}
