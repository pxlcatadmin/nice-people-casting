"use client";

import { useEffect } from "react";
import { justReturnedToBoard, noteBoardExit } from "./backLink";

/**
 * On a castings board: when a casting is opened from it in this tab, note which one,
 * so that casting's "Back to castings" can step back to this board (see backLink.ts).
 * Only needed in browsers without the Navigation API; harmless elsewhere.
 * Also lets go of a tap that's the rest of a double tap on the casting's "Back to castings".
 */
export function BoardExitMark({ path }: { path: string }) {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      if (link.origin !== window.location.origin || link.pathname.startsWith("/castings")) return;
      if (justReturnedToBoard()) {
        // The second tap of a double tap on "Back to castings", not a tap on this casting.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      noteBoardExit(path, link.pathname);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [path]);
  return null;
}
