"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** How far the pointer has to move before a press becomes a drag. */
const THRESHOLD = 5;
/** Start scrolling the page when the pointer is this close to the top or bottom. */
const EDGE = 72;

type Drag = {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
};

/**
 * Drag to reorder a vertical list, with a line showing exactly where the row
 * will land. Works with a mouse (press anywhere on the row) and with touch
 * (press the grip handle, which has touch-action: none so the page doesn't
 * scroll instead). The page scrolls when you drag near the top or bottom.
 * Escape cancels.
 *
 * Rows are found by `[data-drag-id]` inside the list element. `onDrop` gets
 * the dragged id and its new index in the list without it.
 */
export function useRowDrag({
  ids,
  enabled,
  onDrop,
}: {
  ids: string[];
  enabled: boolean;
  onDrop: (id: string, index: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [line, setLine] = useState<{ top: number; index: number } | null>(null);

  const idsRef = useRef(ids);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    idsRef.current = ids;
    dropRef.current = onDrop;
  });

  /** Where the row would land for the pointer's current height. */
  const measure = useCallback((y: number, id: string) => {
    const list = listRef.current;
    if (!list) return null;
    const box = list.getBoundingClientRect();
    const rows = idsRef.current
      .filter((x) => x !== id)
      .map((x) => list.querySelector<HTMLElement>(`[data-drag-id="${CSS.escape(x)}"]`))
      .filter((el): el is HTMLElement => !!el);
    if (rows.length === 0) return null;
    let index = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    const top =
      index < rows.length
        ? rows[index].getBoundingClientRect().top - box.top
        : rows[rows.length - 1].getBoundingClientRect().bottom - box.top;
    return { top, index };
  }, []);

  const stop = useCallback((commit: boolean) => {
    const d = drag.current;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    if (d?.active) {
      // The click that follows a drag must not open the row.
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      if (commit) {
        const at = measure(d.y, d.id);
        // Only save if it actually moved.
        if (at && at.index !== idsRef.current.indexOf(d.id)) dropRef.current(d.id, at.index);
      }
    }
    setDragging(null);
    setLine(null);
    document.documentElement.style.removeProperty("cursor");
  }, [measure]);

  useEffect(() => {
    // Scroll near the edges while dragging, and keep the line in step.
    function tick() {
      const d = drag.current;
      if (!d?.active) return;
      const vh = window.innerHeight;
      let dy = 0;
      if (d.y < EDGE) dy = -Math.ceil(((EDGE - d.y) / EDGE) * 14);
      else if (d.y > vh - EDGE) dy = Math.ceil(((d.y - (vh - EDGE)) / EDGE) * 14);
      if (dy) window.scrollBy(0, dy);
      setLine(measure(d.y, d.id));
      frame.current = requestAnimationFrame(tick);
    }
    function onMove(e: PointerEvent) {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      d.x = e.clientX;
      d.y = e.clientY;
      if (!d.active) {
        if (Math.hypot(d.x - d.startX, d.y - d.startY) < THRESHOLD) return;
        d.active = true;
        setDragging(d.id);
        document.documentElement.style.cursor = "grabbing";
        frame.current = requestAnimationFrame(tick);
      }
      e.preventDefault();
    }
    const onUp = (e: PointerEvent) => drag.current?.pointerId === e.pointerId && stop(true);
    const onCancel = (e: PointerEvent) => drag.current?.pointerId === e.pointerId && stop(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current?.active) {
        e.preventDefault();
        e.stopPropagation();
        stop(false);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(frame.current);
    };
  }, [stop, measure]);

  /** Spread on the row. A mouse can start a drag anywhere on it that isn't a control. */
  const rowProps = (id: string) => ({
    "data-drag-id": id,
    onPointerDown: (e: ReactPointerEvent) => {
      if (!enabled || e.pointerType !== "mouse" || e.button !== 0) return;
      if ((e.target as Element).closest("button, a, input, select, textarea, label, [data-no-drag]")) return;
      drag.current = { id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, active: false };
    },
  });

  /** Spread on the grip. Touch and pen start a drag only from here. */
  const handleProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (!enabled || e.button !== 0) return;
      e.stopPropagation();
      drag.current = { id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, active: false };
    },
    style: { touchAction: "none" as const },
  });

  /** True straight after a drag, so the row's click handler can ignore it. */
  const justDragged = () => suppressClick.current;

  return { listRef, dragging, line, rowProps, handleProps, justDragged };
}
