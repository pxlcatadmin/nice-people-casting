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
 * everything else on the page follow along while typing.
 */
export function NotesField({
  id,
  name,
  value,
  onChange,
  save,
  onDirtyChange,
  onBackgroundFail,
}: {
  id: string;
  name: string;
  value: string;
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
  const [state, setState] = useState<SaveState>("idle");
  const saved = useRef(value ?? "");
  const draft = useRef(value ?? "");
  const timer = useRef<number | null>(null);
  const seq = useRef(0);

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
  // Moving to someone else (or leaving the page) sends whatever wasn't saved yet.
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      const text = draft.current;
      if (text === saved.current) return;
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
          onChange(text);
          const dirty = text !== saved.current;
          onDirtyChange(id, dirty);
          if (state === "saved" || state === "error") setState("idle");
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = dirty ? window.setTimeout(flush, DEBOUNCE_MS) : null;
        }}
        onBlur={flush}
        placeholder="Add notes. Type Role: Hero to group them on the client page."
        rows={3}
        aria-describedby={statusId}
        className="field resize-y min-h-20 max-sm:text-base"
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
