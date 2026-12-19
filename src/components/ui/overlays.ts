"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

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

/*
 * Escape closes the newest open dialog or menu, and only that: a page's own Escape
 * (the website board's "Esc closes everyone", the job page clearing its ticks) doesn't
 * also run. One listener on <html>: that's after anything inside the dialog or menu has
 * had its turn (they're drawn into <body>, where React handles their keys, so a note
 * field can still take Escape to blur by calling preventDefault), and before anything
 * the page listens for on document or window.
 *
 * It stays out of the way of a focused toast (data-own-escape: it closes itself) and of
 * anything else laid over the dialog that handles its own keys (a full-screen photo).
 */
type EscapeLayer = { onEscape: () => void; element: () => Element | null };
const escapeLayers: EscapeLayer[] = [];

function onEscapeKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
  const top = escapeLayers[escapeLayers.length - 1];
  if (!top) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest("[data-own-escape]")) return;
  // Focus in a dialog or menu that isn't one of these (a full-screen photo): it has its own Escape.
  const over = target?.closest('[aria-modal="true"], [role="menu"]');
  if (
    over &&
    !escapeLayers.some((layer) => {
      const el = layer.element();
      return !el || el.contains(over) || over.contains(el);
    })
  )
    return;
  e.preventDefault();
  e.stopPropagation();
  top.onEscape();
}

/**
 * While `active`, Escape calls `onEscape` (newest first: a menu opened in a dialog
 * closes before the dialog), and the page's own Escape shortcuts don't run.
 * `element` is the open thing itself, so Escape pressed in something else laid
 * over it (that isn't using this) is left to that.
 */
export function useEscapeLayer(active: boolean, onEscape: () => void, element?: () => Element | null) {
  const latest = useRef({ onEscape, element });
  useEffect(() => {
    latest.current = { onEscape, element };
  });
  useLayoutEffect(() => {
    if (!active) return;
    const layer: EscapeLayer = { onEscape: () => latest.current.onEscape(), element: () => latest.current.element?.() ?? null };
    if (escapeLayers.length === 0) document.documentElement.addEventListener("keydown", onEscapeKey);
    escapeLayers.push(layer);
    return () => {
      const i = escapeLayers.indexOf(layer);
      if (i !== -1) escapeLayers.splice(i, 1);
      if (escapeLayers.length === 0) document.documentElement.removeEventListener("keydown", onEscapeKey);
    };
  }, [active]);
}
