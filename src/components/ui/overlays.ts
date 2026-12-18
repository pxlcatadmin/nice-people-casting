"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

/*
 * Which dialogs and menus are open right now, so toasts can keep out of their way.
 * Modal and Menu report themselves; anything else drawn over the page can call
 * useOverlay("dialog", open) too.
 *
 * A toast that was showing when a dialog or menu opened waits behind it, its timer
 * held, so its Undo is still there once it closes. A toast raised while a dialog is
 * open (the dialog's own "Copied", "Couldn't save") shows above that dialog instead.
 */

let dialogs = 0;
let menus = 0;
/* Goes up each time a dialog opens with none open before it; 0 while none is open.
   A toast remembers the one it was raised in. */
let session = 0;
let sessions = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Report a dialog or menu while it's open. */
export function useOverlay(kind: "dialog" | "menu", open: boolean) {
  // A layout effect, so toasts move in the same frame the dialog opens or closes:
  // one raised by the click that closes a dialog ("Changes saved") never flashes above it.
  useLayoutEffect(() => {
    if (!open) return;
    if (kind === "menu") menus++;
    else if (dialogs++ === 0) session = ++sessions;
    emit();
    return () => {
      if (kind === "menu") menus--;
      else if (--dialogs === 0) session = 0;
      emit();
    };
  }, [kind, open]);
}

/** The open dialog session right now (0 when no dialog is open). */
export function currentDialogSession() {
  return session;
}

export function useDialogSession() {
  return useSyncExternalStore(subscribe, () => session, () => 0);
}

export function useMenuOpen() {
  return useSyncExternalStore(subscribe, () => menus > 0, () => false);
}

/* Anything else modal laid over the page that doesn't report itself (the client page's
   full-screen photos): it's added straight to <body>, so watch that. */
function subscribeBody(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}

export function useModalOnScreen() {
  return useSyncExternalStore(subscribeBody, () => document.querySelector('[aria-modal="true"]') !== null, () => false);
}
