"use client";

import { useEffect, useRef } from "react";

/**
 * For the server's 404 page. Someone mid-way through an application whose
 * casting was then taken down, who reloads, lands here still on the extra
 * history entry the form keeps (see [slug]/page.tsx). Step back off it, or
 * the first Back would do nothing. The form's own "not found" page drops it
 * itself, so this goes only on the server's 404.
 */
export function DropFormHistoryEntry() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (window.history.state?.npFormStep) window.history.back();
  }, []);
  return null;
}
