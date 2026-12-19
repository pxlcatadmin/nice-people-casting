"use client";

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton";
import { useOverlayHistory } from "./overlayHistory";
import { useEscapeLayer, useOverlay } from "./overlays";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  /** Buttons along the bottom. Always visible: the body scrolls, the footer doesn't. */
  footer?: ReactNode;
  /** sm = max-w-md, md = max-w-lg, lg = max-w-2xl. Phones always get a full-width bottom sheet. */
  size?: "sm" | "md" | "lg";
  /** "top": on a computer it sits near the top of the screen instead of in the middle,
   *  so a form that grows or shrinks (a switch that shows more fields) doesn't jump. */
  align?: "center" | "top";
  /** Set to false while saving: Escape, the backdrop and the X stop closing it. */
  dismissible?: boolean;
  /** Name for screen readers when there is no visible title. */
  "aria-label"?: string;
  /** id of the element that describes the dialog, when it isn't `description` (e.g. a confirm's body). */
  "aria-describedby"?: string;
  /** "alertdialog" for confirmations. */
  role?: "dialog" | "alertdialog";
  /** false for a page that gives this dialog a history entry itself (the client's picks sheet).
   *  Otherwise Back or swiping back closes it, the same as its X. */
  history?: boolean;
  className?: string;
  children?: ReactNode;
};

const SIZES = {
  sm: "sm:max-w-md",
  md: "sm:max-w-lg",
  lg: "sm:max-w-2xl",
} as const;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const FIELDS =
  'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), select:not([disabled]), textarea:not([disabled])';

/* Open modals, newest last. Only the top one reacts to Escape and Tab. */
const stack: string[] = [];
/* Body scroll lock shared between stacked modals. */
let lockCount = 0;
let savedOverflow = "";
let savedPaddingRight = "";

function lockScroll() {
  if (lockCount++ > 0) return;
  const body = document.body;
  savedOverflow = body.style.overflow;
  savedPaddingRight = body.style.paddingRight;
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  body.style.overflow = "hidden";
  if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
}

function unlockScroll() {
  if (--lockCount > 0) return;
  document.body.style.overflow = savedOverflow;
  document.body.style.paddingRight = savedPaddingRight;
}

function visible(el: HTMLElement) {
  return el.getClientRects().length > 0;
}

const subscribeNothing = () => () => {};

/*
 * On a phone the dialog is a sheet along the bottom: pulling its top part (the grab bar,
 * title and X row) down closes it, the same as its X. Only a clear downward pull counts,
 * and only from there, so the sheet's own content still scrolls as normal. A short pull
 * springs back. If it doesn't close (it asks first, or is busy) it springs back too.
 */
const PHONE = "(max-width: 639.98px)";
const NOT_A_HANDLE = "button, a, input, textarea, select, label, [role='button']";

function useSwipeToClose(panelRef: RefObject<HTMLDivElement | null>, close: () => void, enabled: boolean) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    dy: number;
    active: boolean;
    lastY: number;
    lastT: number;
    speed: number;
  } | null>(null);

  function settleBack(panel: HTMLElement) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.style.transition = reduce ? "" : "transform 200ms ease-out";
    panel.style.transform = "";
    if (!reduce) {
      const done = () => {
        panel.style.transition = "";
        panel.removeEventListener("transitionend", done);
      };
      panel.addEventListener("transitionend", done);
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (!enabled || !e.isPrimary || e.button !== 0 || !window.matchMedia(PHONE).matches) return;
    if (e.target instanceof Element && e.target.closest(NOT_A_HANDLE)) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dy: 0, active: false, lastY: e.clientY, lastT: e.timeStamp, speed: 0 };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    const panel = panelRef.current;
    if (!d || e.pointerId !== d.id || !panel) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // Sideways or upwards: not a pull to close.
      if (dy <= 0 || dy < Math.abs(dx) * 1.2) {
        drag.current = null;
        return;
      }
      d.active = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* the finger already lifted */
      }
      panel.style.animation = "none";
      panel.style.transition = "none";
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    d.dy = Math.max(0, dy);
    panel.style.transform = `translateY(${d.dy}px)`;
  }

  function onPointerEnd(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const panel = panelRef.current;
    if (!d.active || !panel) return;
    // Far enough, or let go mid-flick (a finger that stopped before lifting isn't a flick).
    const flick = d.speed > 0.5 && e.timeStamp - d.lastT < 100;
    const far = d.dy > Math.min(120, panel.offsetHeight * 0.3) || (flick && d.dy > 30);
    if (e.type === "pointerup" && far) {
      close();
      // Still open (it asked first, or it's saving): back into place.
      setTimeout(() => {
        if (panel.isConnected) settleBack(panel);
      }, 50);
    } else {
      settleBack(panel);
    }
  }

  return { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd };
}

/**
 * The one dialog. Centred card on desktop, bottom sheet on phones.
 *
 *   <Modal open={open} onClose={() => setOpen(false)} title="New callout"
 *     footer={<><button className="btn btn-secondary" onClick={close}>Cancel</button>
 *               <button className="btn btn-primary">Create</button></>}>
 *     ...fields...
 *   </Modal>
 *
 * Focus goes to the first element with data-autofocus (or React autoFocus), else the
 * first field, else the dialog. Tab stays inside, and focus goes back to whatever
 * opened it when it closes. Back or swiping back closes it, like its X.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  size = "md",
  align = "center",
  dismissible = true,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  role = "dialog",
  history = true,
  className = "",
  children,
}: ModalProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const panelRef = useRef<HTMLDivElement>(null);
  const isClient = useSyncExternalStore(subscribeNothing, () => true, () => false);
  // Toasts already showing wait behind the dialog; its own toasts show above it.
  useOverlay("dialog", open && isClient);

  // Latest props for the listeners, without re-running the open/close effect.
  const latest = useRef({ onClose, dismissible });
  useEffect(() => {
    latest.current = { onClose, dismissible };
  });

  // Back or swiping back closes it, the same as its X (so a form with changes still asks
  // first, and it stays open while saving). Closed any other way, it steps back off its entry.
  const close = () => {
    if (latest.current.dismissible) latest.current.onClose();
  };
  useOverlayHistory(open && isClient, close, { enabled: history });
  // Escape closes it (only the newest one, and nothing on the page underneath reacts too).
  useEscapeLayer(open && isClient, close, () => panelRef.current);
  // On a phone, pulling the sheet's top part down closes it, like its X.
  const swipe = useSwipeToClose(panelRef, close, dismissible);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stack.push(id);
    lockScroll();

    // Move focus in, unless React's autoFocus already did.
    if (!panel.contains(document.activeElement)) {
      const target =
        panel.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
        [...panel.querySelectorAll<HTMLElement>(FIELDS)].find(visible) ??
        panel;
      target.focus({ preventScroll: true });
    }

    // Tab stays inside the newest dialog. (Escape: useEscapeLayer above.)
    function onKeyDown(e: KeyboardEvent) {
      if (stack[stack.length - 1] !== id || e.defaultPrevented) return;
      if (e.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active) || active === panel) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const i = stack.lastIndexOf(id);
      if (i !== -1) stack.splice(i, 1);
      unlockScroll();
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, id, isClient]);

  if (!open || !isClient) return null;

  const requestClose = () => {
    if (dismissible) onClose();
  };
  const hasBody = children !== undefined && children !== null && children !== false;
  const safeBottom = "pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6";

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center sm:p-6 ${
        align === "top" ? "sm:items-start" : "sm:items-center"
      }`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/40 motion-safe:animate-[fadeImage_150ms_ease-out]"
        onClick={requestClose}
      />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : ariaLabel}
        aria-describedby={ariaDescribedBy ?? (description ? descId : undefined)}
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl outline-none motion-safe:animate-[fadeIn_150ms_ease-out] sm:max-h-[85dvh] sm:rounded-2xl ${
          align === "top" ? "sm:mt-[6vh]" : ""
        } ${SIZES[size]} ${className}`}
      >
        {/* The grab bar: phones only, where the dialog is a sheet that can be pulled down. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full bg-neutral-300 sm:hidden"
        />
        <div
          {...swipe}
          className={`flex shrink-0 items-start gap-3 px-5 pt-5 max-sm:touch-none sm:px-6 sm:pt-6 ${
            !hasBody && !footer ? safeBottom : ""
          }`}
        >
          <div className="min-w-0 flex-1">
            {title && (
              <h2 id={titleId} className="text-base font-semibold text-nice-black">
                {title}
              </h2>
            )}
            {description && (
              <p id={descId} className="mt-1 text-sm text-neutral-500">
                {description}
              </p>
            )}
          </div>
          <IconButton aria-label="Close" onClick={requestClose} disabled={!dismissible} className="-mr-2 -mt-1">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </IconButton>
        </div>
        {hasBody && (
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 text-sm sm:px-6 ${
              footer ? "pb-4" : safeBottom
            }`}
          >
            {children}
          </div>
        )}
        {footer && (
          <div
            className={`flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 sm:px-6 ${
              hasBody ? "pt-1" : "pt-5"
            } ${safeBottom}`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
