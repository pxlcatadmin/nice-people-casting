"use client";

import { useEffect, useRef } from "react";
import { onHistoryTraverse, useOverlayHistory } from "@/components/ui/overlayHistory";

/**
 * Put inside a Menu's trigger, with the trigger's own props:
 *
 *   trigger={(props) => <><MenuBack open={props["aria-expanded"]} triggerId={props.id} /><button {...props}>…</button></>}
 *
 * While the menu is open it has a history entry of its own, so Back (or swiping
 * back on a phone) closes just the menu and leaves the board where it was, with
 * focus back on the button that opened it. The Menu closes itself on Back; this
 * keeps the page from going too.
 */
export function MenuBack({ open, triggerId }: { open: boolean; triggerId: string }) {
  const closedByBack = useRef(false);
  useOverlayHistory(open, () => {});
  useEffect(() => {
    if (!open) return;
    closedByBack.current = false;
    return onHistoryTraverse(() => {
      closedByBack.current = true;
    });
  }, [open]);
  useEffect(() => {
    if (open || !closedByBack.current) return;
    closedByBack.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.getElementById(triggerId)?.focus({ preventScroll: true });
  }, [open, triggerId]);
  return null;
}
