"use client";

import { useEffect, useLayoutEffect, useRef, type ComponentProps } from "react";
import { Menu } from "@/components/ui/Menu";
import { afterOverlaysClosed, onHistoryTraverse, overlayEntryState, useOverlayHistory } from "@/components/ui/overlayHistory";

/**
 * A Menu for the castings list (a card's ⋮, its Open and Public buttons, Sort). While it's
 * open it has a history entry of its own, like a dialog, so Back, swiping back or Android's
 * Back closes just the menu and you stay on the list; the next Back leaves as usual.
 * Not for a menu inside a dialog: there Back already closes just the menu.
 */
export function ListMenu({ trigger, ...props }: ComponentProps<typeof Menu>) {
  return (
    <Menu
      {...props}
      trigger={(p) => (
        <>
          <BackClosesMenu open={p["aria-expanded"]} toggle={p.onClick} triggerId={p.id} />
          {trigger(p)}
        </>
      )}
    />
  );
}

function BackClosesMenu({ open, toggle, triggerId }: { open: boolean; toggle: () => void; triggerId: string }) {
  const latest = useRef({ open, toggle });
  useEffect(() => {
    latest.current = { open, toggle };
  });
  /*
   * Closed by Back while using the keyboard: focus goes back to its button, as with Escape,
   * so the next Tab carries on from there. (Opened with a tap or click, focus is left alone,
   * so no focus ring shows up after swiping back.)
   */
  const refocus = useRef(false);
  const noteBack = () => {
    refocus.current = !!document.activeElement?.matches(":focus-visible");
  };
  useEffect(() => {
    if (!open) return;
    return onHistoryTraverse(noteBack);
  }, [open]);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) document.getElementById(triggerId)?.focus({ preventScroll: true });
  }, [open, triggerId]);
  // Before the menu's entry is added (the next hook), so the list's own entry is held first.
  useLayoutEffect(() => {
    if (!open) return;
    const path = window.location.pathname;
    holdScroll();
    return () => releaseScroll(path);
  }, [open]);
  // Back closes an open menu by itself (and this entry then steps off): this only runs
  // if Back reached the entry before the menu was listening, and closes it the same way.
  useOverlayHistory(open, () => {
    if (!latest.current.open) return;
    noteBack();
    latest.current.toggle();
  });
  return null;
}

/*
 * Scrolling closes a menu. Safari then puts the page back where it was when the menu
 * opened, as its entry is stepped off. So while a menu is open the list's own entry
 * doesn't restore scroll ("manual", which stays on it as the menu's entry steps off),
 * and gets its own setting back once that entry (or a dialog's that took it over) is gone.
 */
let holds = 0;
/** The list entry's own setting, while it's held or waiting to be put back. */
let pageMode: ScrollRestoration | null = null;

function holdScroll() {
  holds += 1;
  if (pageMode === null) pageMode = window.history.scrollRestoration;
  window.history.scrollRestoration = "manual";
}

function releaseScroll(path: string) {
  holds = Math.max(0, holds - 1);
  const putBack = () => {
    if (holds > 0 || pageMode === null) return;
    if (window.location.pathname !== path) {
      // Gone to another page: its entry has its own setting.
      pageMode = null;
      return;
    }
    // A dialog opened from the menu has its entry now: wait until that's gone too.
    if (overlayEntryState()) {
      setTimeout(putBack, 300);
      return;
    }
    window.history.scrollRestoration = pageMode;
    pageMode = null;
  };
  // Once the step back has landed, and after Safari has looked at the setting for it.
  afterOverlaysClosed(() => setTimeout(putBack, 0));
}
