"use client";

import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { useToast } from "@/components/ui/UIProvider";

/*
 * Photo grid for the application form (digitals and portfolio).
 *
 * - Checks each picked file opens as an image before adding it, so a HEIC or a
 *   broken file is turned away now with a note, not lost at upload time.
 * - Says how many are added, how many more are needed, and when the limit cut
 *   some off.
 * - Photos can be dropped onto the grid on a computer; a drop that misses the
 *   grid doesn't open the photo in the tab and lose the form.
 * - Removing a photo can be undone from the toast.
 * - Picks and drops are checked one batch at a time, and the room left is
 *   worked out after each check, so two quick drops can't go over the limit.
 */

/** tag: a small label on the photo, e.g. "Saved" for one from a saved profile. */
export type PhotoItem = { key: string; src: string; tag?: string };

// One preview URL per File for the life of the page, so re-renders and Undo
// reuse it instead of making a new one each time.
const previewCache = new WeakMap<File, string>();
export function previewFor(file: File) {
  let url = previewCache.get(file);
  if (!url) {
    url = URL.createObjectURL(file);
    previewCache.set(file, url);
  }
  return url;
}

/** Resolves true if the browser can open the file as an image. */
function opensAsImage(file: File): Promise<boolean> {
  if (file.type && !file.type.startsWith("image/")) return Promise.resolve(false);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(false), 15000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 0);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    img.src = previewFor(file);
  });
}

export function PhotoPicker({
  id,
  noun = "photo",
  items,
  max,
  min = 0,
  required = false,
  error,
  onAdd,
  onRemove,
}: {
  /** Used for element ids, e.g. "digis". */
  id: string;
  noun?: string;
  items: PhotoItem[];
  max: number;
  min?: number;
  required?: boolean;
  error?: string;
  /** Files that opened fine, already cut to the room left. */
  onAdd: (files: File[]) => void;
  /** Remove the photo at index; return a function that puts it back. */
  onRemove: (index: number) => (() => void) | void;
}) {
  const toast = useToast();
  const uid = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [dragging, setDragging] = useState(false);

  const count = items.length;
  const room = Math.max(0, max - count);
  // The latest count, for a batch that finishes checking after other changes.
  const countRef = useRef(count);
  useEffect(() => {
    countRef.current = count;
  }, [count]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const need = required ? Math.max(0, min - count) : 0;
  const errorId = `${id}-error`;
  const noticeId = `${uid}-notice`;

  // A photo dropped just outside the grid would otherwise open in the tab and
  // throw the form away.
  useEffect(() => {
    const stop = (e: Event) => {
      const dt = (e as unknown as DragEvent).dataTransfer;
      if (dt && Array.from(dt.types || []).includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const accept = (picked: File[]) => {
    if (picked.length === 0) return;
    queueRef.current = queueRef.current.then(() => check(picked)).catch(() => setChecking(false));
  };

  const check = async (picked: File[]) => {
    setNotice("");
    setChecking(true);
    const results = await Promise.all(picked.map(opensAsImage));
    setChecking(false);
    const good = picked.filter((_, i) => results[i]);
    const bad = picked.filter((_, i) => !results[i]);
    const roomNow = Math.max(0, max - countRef.current);
    const added = good.slice(0, roomNow);
    const left = good.length - added.length;

    const notes: string[] = [];
    if (bad.length > 0) {
      notes.push(
        `We couldn't open ${bad.length === 1 ? `"${bad[0].name}"` : `${bad.length} of those files`}. ` +
          `Use JPG or PNG photos. On an iPhone, choose them from Photos rather than Files.`
      );
    }
    if (left > 0) {
      notes.push(
        roomNow === 0
          ? `You've added the most we take (${max}). Remove one to add another.`
          : `You can add up to ${max}, so the last ${left} ${left === 1 ? "wasn't" : "weren't"} added.`
      );
    }
    setNotice(notes.join(" "));
    if (added.length > 0) {
      // Count them now, so a batch queued behind this one sees them before the next render.
      countRef.current += added.length;
      onAdd(added);
    }
  };

  const remove = (index: number) => {
    const undo = onRemove(index);
    setNotice("");
    if (undo) {
      toast("Photo removed", { action: { label: "Undo", onClick: undo } });
    }
    // Keep keyboard focus in the grid: the next photo's remove button, or Add.
    requestAnimationFrame(() => {
      const buttons = gridRef.current?.querySelectorAll<HTMLButtonElement>("[data-remove]");
      const target = buttons?.[index] ?? buttons?.[index - 1] ?? addRef.current;
      target?.focus();
    });
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    accept(Array.from(e.dataTransfer.files || []));
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-3 text-xs text-neutral-500">
        <span>
          {required ? `At least ${min} needed` : "Optional"}, up to {max}
        </span>
        <span aria-live="polite">
          {checking
            ? "Adding…"
            : `${count} of ${max} added${need > 0 && count > 0 ? ` · ${need} more needed` : ""}`}
        </span>
      </div>

      <div
        ref={gridRef}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
        className={`grid grid-cols-3 gap-2 rounded-lg transition-shadow ${
          dragging ? "ring-2 ring-neutral-400 ring-offset-4" : ""
        }`}
      >
        {items.map((item, i) => (
          <div key={item.key} className="relative aspect-[3/4] rounded-lg overflow-hidden bg-nice-gray">
            {/* eslint-disable-next-line @next/next/no-img-element -- local previews and stored photos */}
            <img
              src={item.src}
              alt={`${item.tag ? `${item.tag} ${noun}` : `${noun[0].toUpperCase()}${noun.slice(1)}`} ${i + 1}`}
              className="w-full h-full object-cover"
            />
            {item.tag && (
              <span
                aria-hidden="true"
                className="absolute bottom-1.5 left-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-neutral-700"
              >
                {item.tag}
              </span>
            )}
            <button
              type="button"
              data-remove
              onClick={() => remove(i)}
              aria-label={`Remove ${noun} ${i + 1}`}
              className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors before:absolute before:-inset-1.5 before:content-['']"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
        ))}

        {room > 0 && (
          <button
            ref={addRef}
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={checking}
            data-invalid={error ? "true" : undefined}
            aria-describedby={[error ? errorId : "", notice ? noticeId : ""].filter(Boolean).join(" ") || undefined}
            className={`aspect-[3/4] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1.5 px-2 text-center text-neutral-500 hover:border-neutral-400 hover:text-neutral-700 transition-colors ${
              error ? "border-red-300" : "border-nice-border"
            }`}
          >
            <svg aria-hidden="true" className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4" />
            </svg>
            <span className="text-xs">{count === 0 ? `Add ${noun}s` : `Add more`}</span>
            <span className="hidden sm:block text-[11px] leading-tight text-neutral-500">or drop them here</span>
          </button>
        )}
      </div>

      {error && (
        <p id={errorId} className="error-text mt-2">
          {error}
        </p>
      )}
      {notice && (
        <p id={noticeId} role="status" className="mt-3 p-3 rounded-lg bg-nice-gray text-xs text-neutral-600">
          {notice}
        </p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          accept(files);
        }}
        className="hidden"
      />
    </div>
  );
}
