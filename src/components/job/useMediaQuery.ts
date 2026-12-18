"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * True while the media query matches. False on the server and during hydration,
 * so render the phone layout (or something that works for both) by default.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  );
}
