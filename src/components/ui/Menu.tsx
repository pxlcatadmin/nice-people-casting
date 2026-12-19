"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { onHistoryTraverse, useOverlayHistory } from "./overlayHistory";
import { useEscapeLayer, useOverlay } from "./overlays";

export type MenuItem =
  | {
      label: ReactNode;
      onSelect: () => void;
      danger?: boolean;
      disabled?: boolean;
      /** Small grey text on the right, e.g. a shortcut. Hidden from screen readers;
       *  for a real shortcut also pass keyshortcuts, e.g. "E" or "Shift+D". */
      hint?: ReactNode;
      keyshortcuts?: string;
      /** Makes it one of a set of choices (Open / Closed): a tick shows on the chosen
       *  one, and screen readers hear which is chosen. Give every choice a checked. */
      checked?: boolean;
    }
  | "divider";

export type MenuTriggerProps = {
  ref: (node: HTMLElement | null) => void;
  id: string;
  type: "button";
  onClick: () => void;
  onKeyDown: (e: ReactKeyboardEvent) => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
};

type MenuProps = {
  /** Render the button that opens the menu, spreading the props onto it:
   *  trigger={(props) => <IconButton {...props} aria-label="More actions">⋮</IconButton>} */
  trigger: (props: MenuTriggerProps) => ReactNode;
  items: MenuItem[];
  /** Line the menu up with the trigger's left edge (start) or right edge (end). */
  align?: "start" | "end";
  /** Accessible name for the list, e.g. "Actions for Summer Swim". */
  label?: string;
  className?: string;
};

const GAP = 4;
const EDGE = 8;

/*
 * A tap or click outside an open menu only closes it: the button or link under the
 * finger doesn't also go off. The press closes the menu; the click that follows it is
 * stopped before anything sees it. A new press, a scroll (pointercancel) or a moment
 * after letting go without a click forgets about it.
 */
let unarmClick: (() => void) | null = null;

function swallowNextClick(pressed: PointerEvent) {
  unarmClick?.();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    unarm();
  };
  const onNextPress = (e: PointerEvent) => {
    if (e !== pressed) unarm();
  };
  const onUp = () => {
    // The click comes straight after letting go. Without one (a drag, a long press) let go of it.
    timers.push(setTimeout(unarm, 500));
  };
  function unarm() {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointerdown", onNextPress, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", unarm, true);
    timers.forEach(clearTimeout);
    if (unarmClick === unarm) unarmClick = null;
  }
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointerdown", onNextPress, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", unarm, true);
  timers.push(setTimeout(unarm, 5000));
  unarmClick = unarm;
}

function CheckIcon() {
  return (
    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

/**
 * A dropdown of actions. Opens on click, closes on Escape, a click outside,
 * choosing an item, scrolling, Back, or going to another page. Arrow keys move
 * between items. A tap outside only closes it (what's underneath isn't pressed too).
 * While it's open it has a history entry of its own, like a dialog, so Back or
 * swiping back closes just the menu and you stay where you are.
 * It is fixed to the screen, so a card with overflow-hidden never clips it,
 * and it opens upwards when there is no room below.
 */
export function Menu({ trigger, items, align = "end", label, className = "" }: MenuProps) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const menuId = `${baseId}-menu`;
  // The page it was opened on: going to another page closes it.
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  if (openOn !== null && openOn !== pathname) setOpenOn(null);
  const open = openOn !== null;
  const [triggerEl, setTriggerEl] = useState<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Sits over any toast, and holds its timer until the menu closes.
  useOverlay("menu", open);

  const close = useCallback(
    (focusTrigger: boolean) => {
      setOpenOn(null);
      if (focusTrigger) triggerEl?.focus({ preventScroll: true });
    },
    [triggerEl],
  );

  // Escape closes it even when focus isn't in it, before any dialog it's in and before the page.
  useEscapeLayer(open, () => close(true), () => menuRef.current);

  // Back, swiping back or Android's Back closes just the menu: it has a history entry of
  // its own while open, so the page (or the dialog it's in) stays as it was. Closed by Back
  // while using the keyboard, focus goes back to its button, as with Escape; after a tap,
  // focus is left alone, so no focus ring shows up.
  const refocus = useRef(false);
  const closeByBack = useCallback(() => {
    refocus.current = !!document.activeElement?.matches(":focus-visible");
    setOpenOn(null);
  }, []);
  useOverlayHistory(open, closeByBack, { menu: true });
  useEffect(() => {
    if (open) {
      refocus.current = false;
      return;
    }
    if (!refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) triggerEl?.focus({ preventScroll: true });
  }, [open, triggerEl]);

  const enabledItems = () =>
    menuRef.current
      ? [...menuRef.current.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')]
      : [];

  // Position next to the trigger, flip up near the bottom, keep inside the screen,
  // then focus the first item.
  useLayoutEffect(() => {
    if (!open || !triggerEl || !menuRef.current) return;
    const menu = menuRef.current;
    const r = triggerEl.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;

    let left = align === "end" ? r.right - w : r.left;
    left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
    let top = r.bottom + GAP;
    if (top + h > vh - EDGE && r.top - GAP - h >= EDGE) top = r.top - GAP - h;
    top = Math.max(EDGE, Math.min(top, vh - h - EDGE));

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
    enabledItems()[0]?.focus({ preventScroll: true });
  }, [open, triggerEl, align]);

  // Close on outside press, resize, and any scroll that moves the trigger.
  useEffect(() => {
    if (!open) return;
    const start = triggerEl?.getBoundingClientRect();
    function onPointerDown(e: PointerEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerEl?.contains(t)) return;
      setOpenOn(null);
      swallowNextClick(e);
    }
    function onScroll(e: Event) {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      const now = triggerEl?.getBoundingClientRect();
      if (start && now && Math.abs(now.top - start.top) < 2 && Math.abs(now.left - start.left) < 2) return;
      setOpenOn(null);
    }
    function onResize() {
      setOpenOn(null);
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    // Any Back or Forward closes it, even one its own entry didn't catch.
    const stopTraverse = onHistoryTraverse(closeByBack);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      stopTraverse();
    };
  }, [open, triggerEl, closeByBack]);

  function onTriggerKeyDown(e: ReactKeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpenOn(pathname);
    }
  }

  function onMenuKeyDown(e: ReactKeyboardEvent) {
    const list = enabledItems();
    const i = list.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    switch (e.key) {
      case "ArrowDown":
        next = list[(i + 1) % list.length];
        break;
      case "ArrowUp":
        next = list[(i - 1 + list.length) % list.length];
        break;
      case "Home":
        next = list[0];
        break;
      case "End":
        next = list[list.length - 1];
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      case "Tab":
        // Leave the menu; focus carries on from the trigger.
        close(true);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  }

  function choose(item: Exclude<MenuItem, "divider">) {
    if (item.disabled) return;
    close(true);
    item.onSelect();
  }

  return (
    <>
      {trigger({
        ref: setTriggerEl,
        id: triggerId,
        type: "button",
        onClick: () => setOpenOn((on) => (on === null ? pathname : null)),
        onKeyDown: onTriggerKeyDown,
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? menuId : undefined,
      })}
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            aria-labelledby={label ? undefined : triggerId}
            onKeyDown={onMenuKeyDown}
            style={{ position: "fixed", top: 0, left: 0, visibility: "hidden" }}
            className={`z-[60] min-w-[180px] max-w-[calc(100vw-16px)] rounded-xl border border-nice-border bg-white p-1 shadow-lg motion-safe:animate-[fadeImage_100ms_ease-out] ${className}`}
          >
            {items.map((item, idx) =>
              item === "divider" ? (
                <div key={`d${idx}`} role="separator" className="mx-1 my-1 h-px bg-neutral-100" />
              ) : (
                <button
                  key={idx}
                  type="button"
                  role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                  aria-checked={item.checked}
                  tabIndex={-1}
                  aria-disabled={item.disabled || undefined}
                  aria-keyshortcuts={item.keyshortcuts}
                  onClick={() => choose(item)}
                  className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] outline-none active:transform-none sm:h-9 ${
                    item.disabled
                      ? "cursor-not-allowed text-neutral-400"
                      : item.danger
                        ? "text-red-600 hover:bg-red-50 focus-visible:bg-red-50"
                        : "text-nice-black hover:bg-neutral-100 focus-visible:bg-neutral-100"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {item.checked === undefined ? (
                      item.label
                    ) : (
                      <span className="flex items-center gap-2">
                        <span aria-hidden="true" className="flex w-3.5 shrink-0 justify-center">
                          {item.checked && <CheckIcon />}
                        </span>
                        {item.label}
                      </span>
                    )}
                  </span>
                  {item.hint && (
                    <span aria-hidden="true" className="shrink-0 text-xs text-neutral-500">
                      {item.hint}
                    </span>
                  )}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
