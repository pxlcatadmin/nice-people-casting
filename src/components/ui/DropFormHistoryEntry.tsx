"use client";

import { useEffect, useRef } from "react";

/**
 * For the server's 404 page. Someone mid-way through an application whose
 * casting was then taken down, who reloads, lands here still on the history
 * entries the form keeps, one for each step it has moved on to (npFormDepth
 * of them, see [slug]/page.tsx). Step back off all of them, or the first Backs
 * would do nothing. The form's own "not found" page drops them itself, so this
 * goes only on the server's 404.
 */
export function DropFormHistoryEntry() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const state = window.history.state;
    if (!state?.npFormStep) return;
    // The single entry the form kept before ({ npFormStep: true }) is one deep.
    const depth = typeof state.npFormDepth === "number" && state.npFormDepth > 0 ? state.npFormDepth : 1;
    window.history.go(-depth);
  }, []);
  return null;
}
