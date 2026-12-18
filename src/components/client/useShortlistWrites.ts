"use client";

import { useCallback, useRef } from "react";
import type { DeadReason } from "./ShortlistStates";

export type SelectionPatch = { selected?: boolean; note?: string };

export type WriteResult =
  | { ok: true }
  | {
      ok: false;
      /** The link itself has gone (expired, switched off, missing): stop and say so. */
      dead?: DeadReason;
      /** The agency turned picks off for this link while it was open. */
      selectionsOff?: boolean;
      /** The person is no longer on the shortlist. */
      gone?: boolean;
    };

type Entry = { patch: SelectionPatch; waiters: ((r: WriteResult) => void)[] };

/**
 * Saves a client's picks and notes one request at a time per person.
 *
 * Changes made while a request for that person is in flight are merged and
 * sent when it finishes, so the server always ends up with the last thing the
 * client did, however fast they tap or however slow the connection is.
 *
 *   const { write, flushNow } = useShortlistWrites(token);
 *   const result = await write(id, { selected: true });
 */
export function useShortlistWrites(token: string) {
  const pending = useRef(new Map<string, Entry>());
  const inflight = useRef(new Set<string>());

  const send = useCallback(
    async (id: string, patch: SelectionPatch): Promise<WriteResult> => {
      try {
        const res = await fetch(`/api/shortlist/${token}/select`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submission_id: id, ...patch }),
          // Lets a note typed just before the tab closes still arrive.
          keepalive: true,
        });
        if (res.ok) return { ok: true };
        const code = await res
          .json()
          .then((b: { error?: string }) => b?.error)
          .catch(() => undefined);
        if (code === "expired" || code === "revoked" || code === "not_found") return { ok: false, dead: code };
        if (code === "selections_off") return { ok: false, selectionsOff: true };
        if (code === "not_on_shortlist") return { ok: false, gone: true };
        return { ok: false };
      } catch {
        return { ok: false };
      }
    },
    [token],
  );

  const flush = useCallback(
    async (id: string) => {
      if (inflight.current.has(id)) return;
      inflight.current.add(id);
      try {
        // Keep going while more changes for this person queued up meanwhile.
        let entry: Entry | undefined;
        while ((entry = pending.current.get(id))) {
          pending.current.delete(id);
          const result = await send(id, entry.patch);
          entry.waiters.forEach((w) => w(result));
        }
      } finally {
        inflight.current.delete(id);
      }
    },
    [send],
  );

  const write = useCallback(
    (id: string, patch: SelectionPatch): Promise<WriteResult> =>
      new Promise((resolve) => {
        const entry = pending.current.get(id);
        if (entry) {
          entry.patch = { ...entry.patch, ...patch };
          entry.waiters.push(resolve);
        } else {
          pending.current.set(id, { patch, waiters: [resolve] });
        }
        flush(id);
      }),
    [flush],
  );

  /**
   * Sends everything still queued straight away, without waiting for requests
   * in flight. For when the page is going away (tab closed, app switched).
   */
  const flushNow = useCallback(() => {
    for (const [id, entry] of pending.current) {
      pending.current.delete(id);
      send(id, entry.patch).then((r) => entry.waiters.forEach((w) => w(r)));
    }
  }, [send]);

  return { write, flushNow };
}
