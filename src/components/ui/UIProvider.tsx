"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Modal } from "./Modal";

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
};

type ToastItem = ToastOptions & { id: number; message: ReactNode };

export type ToastFn = ((message: ReactNode, options?: ToastOptions) => number) & {
  dismiss: (id: number) => void;
};

export type ConfirmOptions = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, and focus starts on Cancel. */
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
      setToasts((list) => [...list, { ...options, id, message }].slice(-MAX_TOASTS));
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
    resolver.current?.(ok);
    resolver.current = null;
    setPending(null);
  }, []);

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

  return (
    <Modal
      open={!!options}
      onClose={() => onSettle(false)}
      size="sm"
      role="alertdialog"
      title={options?.title}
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
            <EnterToConfirm onConfirm={() => onSettle(true)} />
          </>
        )
      }
    >
      {options?.body ? <div className="text-sm text-neutral-600">{options.body}</div> : null}
    </Modal>
  );
}

/** Enter confirms, unless focus is on a button or link (those activate themselves). */
function EnterToConfirm({ onConfirm }: { onConfirm: () => void }) {
  const latest = useRef(onConfirm);
  useEffect(() => {
    latest.current = onConfirm;
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter" || e.defaultPrevented || e.isComposing) return;
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.closest("button, a[href], textarea, select")) return;
      e.preventDefault();
      latest.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

function ToastRegion({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <Toast key={t.id} item={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const duration = item.duration ?? (item.action ? 6000 : 3500);
  const [paused, setPaused] = useState(false);
  const latest = useRef(onDismiss);
  useEffect(() => {
    latest.current = onDismiss;
  });

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => latest.current(), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration]);

  const tone = item.tone ?? "default";

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      onClick={onDismiss}
      // Hovering with a mouse holds it open; taps on phones don't.
      onPointerEnter={(e) => e.pointerType === "mouse" && setPaused(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setPaused(false)}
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
          className="h-7 shrink-0 rounded-full px-3 font-medium text-white hover:bg-white/15 active:transform-none"
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
}
