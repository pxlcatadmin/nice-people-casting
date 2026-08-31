"use client";

import { useEffect } from "react";

/**
 * Records that this tab visited a casting board.
 *
 * The apply form offers a "Back to castings" link, but it cannot rely on
 * document.referrer to detect an in-app arrival: the board links are Next.js
 * <Link> components, which navigate client-side without loading a new
 * document, so the referrer is never set.
 *
 * sessionStorage is the right scope — it is per-tab and cleared when the tab
 * closes, which matches "you were just on the board" far better than a cookie
 * or localStorage would.
 */
export default function BoardVisitMarker({ path }: { path: string }) {
  useEffect(() => {
    try {
      sessionStorage.setItem("np_board_path", path);
    } catch {
      // Private browsing can throw on sessionStorage. The back link is a
      // convenience, so failing silently is correct.
    }
  }, [path]);

  return null;
}
