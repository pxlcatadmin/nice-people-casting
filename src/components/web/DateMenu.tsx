"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Modal } from "@/components/ui/Modal";
import { useOverlayHistory } from "@/components/ui/overlayHistory";
import { useEscapeLayer, useOverlay } from "@/components/ui/overlays";
import { daysAgo, longDate, today } from "./format";

/** The quick options offered when setting a date from the row. */
const WHEN: { label: string; value: () => string }[] = [
  { label: "Today", value: () => today() },
  { label: "Yesterday", value: () => daysAgo(1) },
  { label: "A few days ago", value: () => daysAgo(3) },
  { label: "About a week ago", value: () => daysAgo(7) },
  { label: "About a month ago", value: () => daysAgo(30) },
];

const GAP = 4;
const EDGE = 8;

/*
 * A press outside the open popover only closes it: the button or row under the
 * pointer isn't pressed as well (the same as the site's menus). The click that
 * follows the press is stopped before anything sees it. A new press, a scroll
 * (pointercancel) or letting go without a click forgets about it.
 */
function swallowNextClick(pressed: PointerEvent) {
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
    timers.push(setTimeout(unarm, 500));
  };
  function unarm() {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointerdown", onNextPress, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", unarm, true);
    timers.forEach(clearTimeout);
  }
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointerdown", onNextPress, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", unarm, true);
  timers.push(setTimeout(unarm, 5000));
}

/**
 * A row's date ("spoke 22d ago", "not shot yet") and the small picker it opens.
 *
 * On a computer it is a popover fixed to the screen, so the row's layout can
 * never clip it. On a phone it is a bottom sheet. Either way focus moves into
 * it, arrow keys move between the options, and Escape or Back closes just it
 * (not the open people under it), with focus back on the date. A press outside
 * only closes it. A typed date only saves when Set (or Enter) is pressed:
 * saving on every keystroke used to save "05/12" before the month was typed.
 */
export function DateMenu({
  label,
  question,
  value,
  onPick,
  ariaLabel,
  title,
  className = "",
}: {
  /** What the row shows, e.g. "spoke 22d ago". */
  label: string;
  /** "When did we last speak?" */
  question: string;
  /** The date now saved, if any (YYYY-MM-DD). */
  value?: string;
  onPick: (value: string | null) => void;
  ariaLabel: string;
  title?: string;
  className?: string;
}) {
  const [open, setOpen] = useState<"popover" | "sheet" | null>(null);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);

  const close = useCallback(
    (focusTrigger = true) => {
      setOpen(null);
      if (focusTrigger) trigger?.focus({ preventScroll: true });
    },
    [trigger]
  );

  const pick = (v: string | null) => {
    close();
    onPick(v);
  };

  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open !== null}
        aria-label={ariaLabel}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          if (open) return close();
          setOpen(window.matchMedia("(max-width: 639.98px)").matches ? "sheet" : "popover");
        }}
        className={`relative whitespace-nowrap rounded-md px-1.5 -mx-1.5 py-0.5 text-[12px] hover:bg-neutral-100 before:absolute before:inset-x-0 before:-inset-y-2.5 sm:before:-inset-y-1 ${
          open ? "bg-neutral-100" : ""
        } ${className}`}
      >
        {label}
      </button>

      {open === "popover" && (
        <DatePopover
          anchor={trigger}
          question={question}
          value={value}
          onPick={pick}
          onClose={close}
        />
      )}

      {open === "sheet" && (
        // React passes clicks inside a portal up to the row, which would open or close it.
        <span onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <Modal
            open
            onClose={() => close()}
            size="sm"
            title={question}
            description={value ? `Last logged ${longDate(value)}` : "Nothing logged yet"}
          >
            <DateOptions value={value} onPick={pick} sheet />
          </Modal>
        </span>
      )}
    </>
  );
}

function DatePopover({
  anchor,
  question,
  value,
  onPick,
  onClose,
}: {
  anchor: HTMLElement | null;
  question: string;
  value?: string;
  onPick: (v: string | null) => void;
  onClose: (focusTrigger?: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const headingId = useId();
  // Back closes just this, Escape closes just this, and toasts wait behind it, like a menu.
  useOverlayHistory(true, () => onClose(true));
  useEscapeLayer(true, () => onClose(true), () => ref.current);
  useOverlay("menu", true);

  // Line up under the date's right edge, flip up near the bottom, stay on screen,
  // then put focus on the first option.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = r.right - w;
    left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
    let top = r.bottom + GAP;
    if (top + h > vh - EDGE && r.top - GAP - h >= EDGE) top = r.top - GAP - h;
    top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.visibility = "visible";
    el.querySelector<HTMLElement>("[data-option]")?.focus({ preventScroll: true });
  }, [anchor]);

  // Close on a press outside, a scroll that moves the date, or a resize.
  useEffect(() => {
    const start = anchor?.getBoundingClientRect();
    function onPointerDown(e: PointerEvent) {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose(false);
      swallowNextClick(e);
    }
    function onScroll(e: Event) {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      const now = anchor?.getBoundingClientRect();
      if (start && now && Math.abs(now.top - start.top) < 2 && Math.abs(now.left - start.left) < 2) return;
      onClose(false);
    }
    const onResize = () => onClose(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [anchor, onClose]);

  function onKeyDown(e: ReactKeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    // The date field uses the arrow keys itself.
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const list = [...(ref.current?.querySelectorAll<HTMLElement>("[data-option]") || [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? list[(i + 1) % list.length] : list[(i - 1 + list.length) % list.length];
    e.preventDefault();
    next?.focus();
  }

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        // Tabbing out of the picker closes it.
        if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== anchor) {
          onClose(false);
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ position: "fixed", top: 0, left: 0, visibility: "hidden" }}
      className="z-[60] w-60 rounded-xl border border-nice-border bg-white p-1 shadow-lg motion-safe:animate-[fadeImage_100ms_ease-out]"
    >
      <div className="px-3 pt-2 pb-1.5">
        <p id={headingId} className="text-[13px] font-medium text-nice-black">
          {question}
        </p>
        <p className="text-xs text-neutral-500">{value ? `Last logged ${longDate(value)}` : "Nothing logged yet"}</p>
      </div>
      <DateOptions value={value} onPick={onPick} />
    </div>,
    document.body
  );
}

/** The options themselves, shared by the popover and the phone sheet. */
function DateOptions({
  value,
  onPick,
  sheet = false,
}: {
  value?: string;
  onPick: (v: string | null) => void;
  sheet?: boolean;
}) {
  const [custom, setCustom] = useState(value || today());
  const [problem, setProblem] = useState("");
  const inputId = useId();
  const problemId = useId();
  const max = today();

  // Nothing is saved when the date can't be right, and it says why.
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(custom)) return setProblem("Pick a full date first.");
    if (custom > max) return setProblem("That date hasn't happened yet.");
    onPick(custom);
  };

  const row = `flex w-full items-center rounded-lg px-3 text-left text-[13px] outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 active:transform-none ${
    sheet ? "h-11 text-sm" : "h-9"
  }`;

  return (
    <div className={sheet ? "-mx-2" : ""}>
      {WHEN.map((w, i) => (
        <button
          key={w.label}
          type="button"
          data-option
          data-autofocus={sheet && i === 0 ? "" : undefined}
          onClick={() => onPick(w.value())}
          className={`${row} text-nice-black`}
        >
          {w.label}
        </button>
      ))}
      {/* noValidate: the browser's own bubble shows in some browsers and not others; ours always does */}
      <form noValidate onSubmit={submit} className={`mt-1 flex items-center gap-2 border-t border-neutral-100 px-3 ${sheet ? "pt-3 pb-1" : "pt-2 pb-1.5"}`}>
        <label htmlFor={inputId} className="shrink-0 text-[13px] text-neutral-600">
          On
        </label>
        <input
          id={inputId}
          data-option
          type="date"
          max={max}
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            setProblem("");
          }}
          enterKeyHint="done"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          className="field field-sm min-w-0 flex-1 px-2"
        />
        <button type="submit" data-option className="btn btn-secondary btn-sm shrink-0">
          Set
        </button>
      </form>
      <p id={problemId} role="alert" className={`px-3 text-xs text-red-600 ${problem ? "pb-1.5" : ""}`}>
        {problem}
      </p>
      {value && (
        <button
          type="button"
          data-option
          onClick={() => onPick(null)}
          className={`${row} mt-1 text-neutral-600`}
        >
          Clear
        </button>
      )}
    </div>
  );
}
