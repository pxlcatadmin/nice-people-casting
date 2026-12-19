"use client";

import { useEffect, useMemo, useRef } from "react";
import { prefetchCasting } from "./castingStore";

/** How long the mouse rests on a casting before it starts loading. */
const HOVER_REST = 100;
/** How long a finger rests on it (a scroll moves on sooner). A tap loads it at once. */
const TOUCH_REST = 80;

/**
 * Pointer handlers for a link to a casting: the casting's applicants start
 * loading when the pointer rests on it or a finger touches it, so they're there
 * (or nearly) by the time it opens. Changes nothing on screen.
 */
export function usePrefetchCasting(jobId: string) {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return useMemo(() => {
    const clear = () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    };
    const now = () => {
      clear();
      prefetchCasting(jobId);
    };
    const after = (ms: number) => {
      clear();
      timer.current = window.setTimeout(now, ms);
    };
    return {
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType !== "touch") after(HOVER_REST);
      },
      onPointerLeave: (e: React.PointerEvent) => {
        if (e.pointerType !== "touch") clear();
      },
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === "touch") after(TOUCH_REST);
        else now();
      },
      onPointerUp: (e: React.PointerEvent) => {
        if (e.pointerType === "touch" && timer.current !== undefined) now();
      },
      onPointerCancel: clear,
    };
  }, [jobId]);
}
