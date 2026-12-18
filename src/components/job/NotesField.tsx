"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { parseRoleFromNotes } from "./model";

type SaveState = "idle" | "saving" | "saved" | "error";

const DEBOUNCE_MS = 700;

/**
 * Admin notes for one person. Saves on its own a moment after typing stops, on
 * blur, and when you move to another person, and says so under the box:
 * Saving… / Saved / Not saved. Retry. Mount it with key={submission.id}.
 *
 * The parent keeps the text in its own list (onChange), so the role group and
 * everything else on the page follow along while typing. It also says what the
 * server has (savedValue) and whether a send is on its way (sending), so coming
 * back to someone whose note didn't save says "Not saved" rather than "fine".
 */
export function NotesField({
  id,
  name,
  value,
  savedValue,
  sending,
  onChange,
  save,
  onDirtyChange,
  onBackgroundFail,
}: {
  id: string;
  name: string;
  value: string;
  /** The note as the server has it. */
  savedValue: string;
  /** A send for this note is on its way (perhaps from before this box opened). */
  sending: boolean;
  onChange: (value: string) => void;
  /** Sends the note. keepalive lets the request finish while the page unloads. */
  save: (id: string, notes: string, opts?: { keepalive?: boolean }) => Promise<boolean>;
  /** Tells the page whether this note has changes the server doesn't have yet. */
  onDirtyChange: (id: string, dirty: boolean) => void;
  /** A save that was still going when you moved on failed. */
  onBackgroundFail: (id: string, name: string, notes: string) => void;
}) {
  const fieldId = useId();
  const statusId = useId();
  // Opening on text the server doesn't have: it's either still being sent
  // (you moved on and came straight back) or that send failed.
  const [state, setState] = useState<SaveState>(() =>
    (value ?? "") === savedValue ? "idle" : sending ? "saving" : "error"
  );
  const saved = useRef(savedValue);
  const draft = useRef(value ?? "");
  const timer = useRef<number | null>(null);
  const seq = useRef(0);
  // Waiting on a send that started before this box opened.
  const inherited = useRef((value ?? "") !== savedValue && sending);

  // Latest callbacks for the unmount flush.
  const latest = useRef({ save, onDirtyChange, onBackgroundFail, name });
  useEffect(() => {
    latest.current = { save, onDirtyChange, onBackgroundFail, name };
  });

  const flush = useCallback(async () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const text = draft.current;
    if (text === saved.current) return;
    const mine = ++seq.current;
    setState("saving");
    const ok = await latest.current.save(id, text);
    if (mine !== seq.current) return; // a newer save is on its way
    if (ok) {
      saved.current = text;
      const dirty = draft.current !== saved.current;
      latest.current.onDirtyChange(id, dirty);
      // Typed more while it was saving: the timer onChange set will send that.
      setState(dirty ? "idle" : "saved");
    } else {
      setState("error");
    }
  }, [id]);
  useEffect(() => {
    if (draft.current !== saved.current) onDirtyChange(id, true);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A send made outside this box landed: the one from before it opened, or
  // Retry in the toast.
  useEffect(() => {
    saved.current = savedValue;
    if (draft.current !== savedValue) return;
    latest.current.onDirtyChange(id, false);
    inherited.current = false;
    setState((s) => (s === "error" || s === "saving" ? "saved" : s));
  }, [id, savedValue]);
  useEffect(() => {
    if (sending || !inherited.current) return;
    inherited.current = false;
    if (draft.current !== saved.current && !timer.current) setState("error");
  }, [sending]);

  // Moving to someone else (or leaving the page) sends whatever you typed here
  // that wasn't saved yet. A note that was already "Not saved" when the box
  // opened isn't resent unless you touch it: its toast has Retry.
  const edited = useRef(false);
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      const text = draft.current;
      if (!edited.current || text === saved.current) return;
      const { save: send, onDirtyChange: dirtyChange, onBackgroundFail: failed, name: who } = latest.current;
      send(id, text, { keepalive: true }).then((ok) => {
        if (ok) dirtyChange(id, false);
        else failed(id, who, text);
      });
    };
  }, [id]);

  const role = parseRoleFromNotes(value);

  return (
    <div>
      <label htmlFor={fieldId} className="label">
        Notes
      </label>
      <textarea
        id={fieldId}
        value={value ?? ""}
        onChange={(e) => {
          const text = e.target.value;
          draft.current = text;
          edited.current = true;
          onChange(text);
          const dirty = text !== saved.current;
          onDirtyChange(id, dirty);
          if (state === "saved" || state === "error") setState("idle");
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = dirty ? window.setTimeout(flush, DEBOUNCE_MS) : null;
        }}
        onBlur={flush}
        placeholder="Add notes. Type Role: Hero to group them on the client page."
        // Grows with the note up to about ten lines, then scrolls (where the
        // browser can; elsewhere it stays three lines and can be dragged taller).
        rows={3}
        aria-describedby={statusId}
        className="field resize-y min-h-20 max-h-60 field-sizing-content max-sm:text-base"
      />
      <div className="mt-1.5 flex min-h-5 items-start justify-between gap-3 text-xs">
        <span className="min-w-0 text-neutral-500">
          {role ? (
            <>
              Client page group: <span className="font-medium text-neutral-700">{role}</span>
            </>
          ) : null}
        </span>
        <span id={statusId} role="status" className="shrink-0">
          {state === "saving" && <span className="text-neutral-500">Saving…</span>}
          {state === "saved" && <span className="text-neutral-500">Saved</span>}
          {state === "error" && (
            <span className="text-red-600">
              Not saved.{" "}
              <button type="button" onClick={flush} className="font-medium underline underline-offset-2">
                Retry
              </button>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
