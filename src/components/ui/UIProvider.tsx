"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Modal } from "./Modal";
import { afterOverlaysClosed } from "./overlayHistory";
import { currentDialogSession, useDialogSession, useMenuOpen, useModalOnScreen } from "./overlays";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ToastTone = "default" | "success" | "error";

export type ToastOptions = {
  tone?: ToastTone;
  /** One action, e.g. { label: "Undo", onClick: undo }. Clicking it also closes the toast. */
  action?: { label: string; onClick: () => void };
  /** How long it stays, in ms. Default 3500, or 6000 when there is an action. */
  duration?: number;
  /** A new toast with the same key replaces the one showing (with a fresh timer) instead
   *  of stacking under it, e.g. key: "saved" for repeated "Saved" messages. */
  key?: string;
};

/** session: the dialog that was open when it was raised (0 for none). */
type ToastItem = ToastOptions & { id: number; message: ReactNode; session: number };

export type ToastFn = ((message: ReactNode, options?: ToastOptions) => number) & {
  dismiss: (id: number) => void;
};

export type ConfirmOptions = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button. Focus starts on Cancel and Enter never confirms. */
  danger?: boolean;
};

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

type UIContextValue = { toast: ToastFn; confirm: ConfirmFn };

const UIContext = createContext<UIContextValue | null>(null);

const MAX_TOASTS = 3;
let nextToastId = 1;

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

/**
 * Mounted once in the root layout. Gives every client component
 * useToast() and useConfirm().
 */
export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useMemo<ToastFn>(() => {
    const show = (message: ReactNode, options: ToastOptions = {}) => {
      const id = nextToastId++;
      const session = currentDialogSession();
      setToasts((list) =>
        [
          ...(options.key === undefined ? list : list.filter((t) => t.key !== options.key)),
          { ...options, id, message, session },
        ].slice(-MAX_TOASTS),
      );
      return id;
    };
    return Object.assign(show, { dismiss });
  }, [dismiss]);

  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      // A second confirm while one is open cancels the first.
      resolver.current?.(false);
      resolver.current = resolve;
      setPending(options);
    });
  }, []);

  const settle = useCallback((ok: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setPending(null);
    // Answer once the dialog's history entry is gone, so whatever happens next (going to
    // another page, changing the address, opening another dialog) isn't undone by its step back.
    if (resolve) afterOverlaysClosed(() => resolve(ok));
  }, []);

  // A question belongs to the page that asked it: going to another page (a link, Back
  // to an earlier page) answers it "no" and closes it, instead of it following you there.
  const pathname = usePathname();
  useEffect(() => {
    if (resolver.current) settle(false);
  }, [pathname, settle]);

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <UIContext.Provider value={value}>
      {children}
      <ConfirmDialog pending={pending} onSettle={settle} />
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
    </UIContext.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

function useUI(name: string) {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error(`${name} must be used inside <UIProvider> (it is mounted in the root layout).`);
  return ctx;
}

/**
 *   const toast = useToast();
 *   toast("Saved");
 *   toast("Couldn't save. Try again.", { tone: "error" });
 *   toast("Moved to Pending", { action: { label: "Undo", onClick: undo } });
 */
export function useToast(): ToastFn {
  return useUI("useToast").toast;
}

/**
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Delete this submission?", body: "This can't be undone.",
 *                         confirmLabel: "Delete", danger: true }))) return;
 *
 * It answers once the dialog has closed and its history entry is gone, so it's safe
 * to go to another page or change the address straight after.
 */
export function useConfirm(): ConfirmFn {
  return useUI("useConfirm").confirm;
}

/* ------------------------------------------------------------------ */
/* Confirm dialog                                                      */
/* ------------------------------------------------------------------ */

function ConfirmDialog({
  pending,
  onSettle,
}: {
  pending: ConfirmOptions | null;
  onSettle: (ok: boolean) => void;
}) {
  const options = pending;
  const danger = !!options?.danger;
  const bodyId = useId();

  return (
    <Modal
      open={!!options}
      onClose={() => onSettle(false)}
      size="sm"
      role="alertdialog"
      title={options?.title}
      aria-describedby={options?.body ? bodyId : undefined}
      footer={
        options && (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onSettle(false)}
              data-autofocus={danger ? "" : undefined}
            >
              {options.cancelLabel ?? "Cancel"}
            </button>
            <button
              type="button"
              className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
              onClick={() => onSettle(true)}
              data-autofocus={danger ? undefined : ""}
            >
              {options.confirmLabel}
            </button>
            {
              // A destructive action only ever runs from a deliberate press of its own button.
              !danger && <EnterToConfirm onConfirm={() => onSettle(true)} />
            }
          </>
        )
      }
    >
      {options?.body ? (
        <div id={bodyId} className="text-sm text-neutral-600">
          {options.body}
        </div>
      ) : null}
    </Modal>
  );
}

/**
 * Enter confirms (non-danger confirmations only), but only while focus is inside
 * this dialog and not on a button, link, select or textarea, which handle Enter themselves.
 * So a click on the dialog's text followed by Enter still confirms, and nothing
 * fires when another dialog is stacked on top.
 */
function EnterToConfirm({ onConfirm }: { onConfirm: () => void }) {
  const marker = useRef<HTMLSpanElement>(null);
  const latest = useRef(onConfirm);
  useEffect(() => {
    latest.current = onConfirm;
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter" || e.repeat || e.defaultPrevented || e.isComposing) return;
      const dialog = marker.current?.closest('[role="alertdialog"]');
      const target = e.target;
      if (!dialog || !(target instanceof HTMLElement) || !dialog.contains(target)) return;
      if (target.closest("button, a[href], textarea, select")) return;
      e.preventDefault();
      latest.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  return <span ref={marker} hidden />;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

const LANE = "pointer-events-none fixed inset-x-0 flex flex-col items-center gap-2 px-4";

function ToastRegion({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  const dialog = useDialogSession();
  const menuOpen = useMenuOpen();
  const modalOnScreen = useModalOnScreen();
  const ofDialog = (t: ToastItem) => dialog !== 0 && t.session === dialog;
  const onPage = toasts.filter((t) => !ofDialog(t));
  const inDialog = toasts.filter(ofDialog);

  // The one live region: it is always in the page, so screen readers read each new toast once.
  // The toasts inside have no role of their own, so nothing is announced twice.
  // It has no position or z-index itself, so each lane below stacks against the page's own layers.
  return (
    <section aria-label="Notifications" aria-live="polite" aria-relevant="additions text">
      {/* The page's toasts: above the page's bars (a page with a bar along the bottom lifts them
          over it with useToastOffset()), under any open dialog or menu. While one is open they
          wait behind it, timers held, so a tap meant for the dialog or menu never lands on an
          Undo, and the Undo is still there when it closes. */}
      <div
        style={{ bottom: "var(--toast-offset, calc(1rem + env(safe-area-inset-bottom)))" }}
        className={`${LANE} z-40 motion-safe:transition-[bottom] motion-safe:duration-200`}
      >
        {onPage.map((t) => (
          <Toast key={t.id} item={t} held={dialog !== 0 || menuOpen || modalOnScreen} onDismiss={() => onDismiss(t.id)} />
        ))}
      </div>
      {/* Raised while a dialog is open (its "Copied", "Couldn't save"): above the dialog, where it
          can't cover the dialog's buttons. At the top on phones, where the sheet doesn't reach;
          at the bottom on a computer, under the centred dialog. Only the newest shows, so a pile
          of them can't grow onto the dialog. Menus still open over them. When the dialog closes
          they join the page's toasts. */}
      <div
        className={`${LANE} z-[55] top-[calc(0.75rem+env(safe-area-inset-top))] sm:top-auto sm:bottom-[calc(1rem+env(safe-area-inset-bottom))] [&>*:not(:last-child)]:hidden`}
      >
        {inDialog.map((t, i) => (
          <Toast key={t.id} item={t} held={menuOpen && i === inDialog.length - 1} onDismiss={() => onDismiss(t.id)} />
        ))}
      </div>
    </section>
  );
}

function Toast({ item, held, onDismiss }: { item: ToastItem; held: boolean; onDismiss: () => void }) {
  const duration = item.duration ?? (item.action ? 6000 : 3500);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Where keyboard focus was before it moved onto the toast, to hand it back on dismiss.
  const returnFocus = useRef<HTMLElement | null>(null);
  const latest = useRef(onDismiss);
  useEffect(() => {
    latest.current = onDismiss;
  });

  const paused = hovered || focused || held;
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => latest.current(), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration]);

  // If the toast goes away while focus is on it (Undo, Escape, a click), put focus back.
  // A layout effect, so this runs while the toast is still in the page.
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      const back = returnFocus.current;
      if (node && node.contains(document.activeElement) && back?.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  const tone = item.tone ?? "default";

  return (
    <div
      ref={ref}
      // Escape on a focused toast closes the toast, not the dialog or menu under it.
      data-own-escape=""
      onClick={onDismiss}
      // Hovering with a mouse, or keyboard focus on Undo, holds it open. Taps on phones don't.
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
      onFocus={(e) => {
        if (!focused && e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget)) {
          returnFocus.current = e.relatedTarget;
        }
        setFocused(true);
      }}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
      className="pointer-events-auto flex min-h-10 max-w-full cursor-default items-center gap-3 rounded-full bg-nice-black py-2 pr-2 pl-4 text-[13px] text-white shadow-lg motion-safe:animate-[fadeIn_150ms_ease-out] sm:max-w-md"
    >
      {tone !== "default" && (
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${tone === "error" ? "bg-red-500" : "bg-green-400"}`}
        />
      )}
      <span className={`min-w-0 ${item.action ? "" : "pr-2"}`}>{item.message}</span>
      {item.action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            item.action?.onClick();
            onDismiss();
          }}
          className="h-7 shrink-0 rounded-full px-3 font-medium text-white hover:bg-white/15 focus-visible:outline-white active:transform-none"
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
}
