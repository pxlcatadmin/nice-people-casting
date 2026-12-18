"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NoteStatus } from "./NoteField";
import type { SelectionPatch, WriteResult } from "./useShortlistWrites";

const SAVE_AFTER_MS = 700;

/**
 * Notes the client types about each person, saved without them having to do
 * anything: a short pause after typing, leaving the field, moving to another
 * person, closing the view, switching apps or closing the tab.
 *
 * Each note belongs to the person it was typed for (drafts are kept per id),
 * so text never carries over from one person to the next.
 *
 * A note that fails to save is kept and sent again the next time notes are
 * saved (moving on, closing the sheet, switching apps, closing the tab) and
 * when the connection comes back. onResult hears every result with the
 * person's id, so the page can say so if that person is no longer on screen.
 */
export function useNoteDrafts({
  write,
  flushNow,
  onResult,
}: {
  write: (id: string, patch: SelectionPatch) => Promise<WriteResult>;
  flushNow: () => void;
  /** Every save's result, with whose note it was. */
  onResult?: (result: WriteResult, id: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, NoteStatus>>({});
  const draftsRef = useRef<Record<string, string>>({});
  // What the server has (or is being sent) for each person.
  const sent = useRef(new Map<string, string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // Notes whose last save failed: sent again by commitAll and when back online.
  const failed = useRef(new Set<string>());
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  });

  const setStatus = useCallback((id: string, status: NoteStatus) => {
    setStatuses((prev) => (prev[id] === status ? prev : { ...prev, [id]: status }));
  }, []);

  /** Call once the shortlist has loaded, with the notes the server already has. */
  const reset = useCallback((saved: { id: string; selection_note: string }[]) => {
    sent.current = new Map(saved.map((s) => [s.id, s.selection_note || ""]));
  }, []);

  /** Save this person's note now if it changed. */
  const commit = useCallback(
    (id: string) => {
      const timer = timers.current.get(id);
      if (timer) clearTimeout(timer);
      timers.current.delete(id);

      const draft = draftsRef.current[id];
      if (draft === undefined || sent.current.get(id) === draft) return;
      sent.current.set(id, draft);
      setStatus(id, "saving");

      write(id, { note: draft }).then((result) => {
        const current = draftsRef.current[id];
        if (result.ok) {
          failed.current.delete(id);
          // Only say "Saved" if nothing newer has been typed since.
          if (current === draft) setStatus(id, "saved");
        } else {
          // Forget it was sent, so the next commit or Try again sends it again.
          if (sent.current.get(id) === draft) sent.current.delete(id);
          // Worth sending again later, unless the person or the link has gone.
          if (!result.dead && !result.selectionsOff && !result.gone) failed.current.add(id);
          setStatus(id, "error");
        }
        onResultRef.current?.(result, id);
      });
    },
    [write, setStatus],
  );

  const change = useCallback(
    (id: string, text: string) => {
      draftsRef.current = { ...draftsRef.current, [id]: text };
      setDrafts(draftsRef.current);
      setStatuses((prev) => (prev[id] === "saved" || prev[id] === "error" ? { ...prev, [id]: "idle" } : prev));
      const timer = timers.current.get(id);
      if (timer) clearTimeout(timer);
      timers.current.set(
        id,
        setTimeout(() => commit(id), SAVE_AFTER_MS),
      );
    },
    [commit],
  );

  const retry = useCallback(
    (id: string) => {
      sent.current.delete(id);
      commit(id);
    },
    [commit],
  );

  /** Save every note still waiting for its pause, and send failed ones again. */
  const commitAll = useCallback(() => {
    for (const id of new Set([...timers.current.keys(), ...failed.current])) commit(id);
  }, [commit]);

  // Switching apps on a phone or closing the tab doesn't blur the field,
  // so save there too. Notes that failed go again when the signal is back.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") commitAll();
    };
    const onPageHide = () => {
      commitAll();
      flushNow();
    };
    const onOnline = () => {
      for (const id of [...failed.current]) commit(id);
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
    };
  }, [commit, commitAll, flushNow]);

  /** The note to show for a person: what they've typed, else what's saved. */
  const valueFor = useCallback(
    (id: string, saved: string) => drafts[id] ?? saved ?? "",
    [drafts],
  );

  return {
    valueFor,
    statusFor: (id: string): NoteStatus => statuses[id] ?? "idle",
    change,
    commit,
    commitAll,
    retry,
    reset,
  };
}
