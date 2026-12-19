"use client";

import { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { DateMenu } from "@/components/web/DateMenu";
import { ChevronIcon, CrossIcon, ExternalIcon, GripIcon, PlusIcon } from "@/components/web/icons";
import { PhotoTile } from "@/components/web/PhotoTile";
import { PhotoView } from "@/components/web/PhotoView";
import { useRowDrag } from "@/components/web/useRowDrag";
import { useBoardView } from "@/components/web/useBoardView";
import { overlaysClosed } from "@/components/ui/overlayHistory";
import { shouldIgnoreHotkey } from "@/lib/hotkeys";
import { useConfirm, useToast } from "@/components/ui/UIProvider";
import {
  type DateField,
  CHECK_IN_DAYS,
  type Manifest,
  type Measurements,
  type Model,
  MEASUREMENT_FIELDS,
  daysSince,
  goneQuiet,
  longDate,
  looksNumeric,
  looksTechnical,
  needsTestShoot,
  plural,
  publicFingerprint,
  stripCm,
  today,
  withAgo,
  withCm,
} from "@/components/web/format";

/**
 * Website: the board exactly as it appears on nicepeople.au.
 *
 * Drag a model to move them up or down the board. Drag a photo to reorder
 * their profile. The first photo is the one that shows on the board page.
 * Nothing here touches the live site until Publish is pressed.
 */

/** A photo chosen but not yet on the board. The file is kept so it can be retried. */
interface PendingPhoto {
  id: string;
  slug: string;
  file: File;
  preview: string;
  failed?: boolean;
  /** The name it was saved under. The tile stays until a reload shows the real photo. */
  savedAs?: string;
  /** How many loads had started when it saved. Only a load started after that has it. */
  savedSeq?: number;
}

interface NewSigning {
  id: string;
  name: string;
  signed_on: string;
  days: number;
  photos: number;
}

/**
 * Shrink a photo before it is uploaded.
 *
 * The server rejects anything over about 4.5MB, and photos straight off a
 * camera are routinely bigger, so they failed before reaching it. The site caps
 * images at 1600px when it builds anyway, so nothing is lost by doing it here,
 * and uploads become far quicker.
 *
 * Anything the browser cannot decode (some HEIC files) is passed through
 * untouched rather than lost, and the caller reports it if it is too big.
 */
const MAX_EDGE = 1600;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Thrown when the browser cannot decode a file at all, e.g. HEIC on Chrome. */
class UnreadableImage extends Error {
  constructor(readonly file: File) {
    super(`${file.name} could not be read.`);
  }
}

const isHeic = (f: File) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);

async function shrinkForUpload(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the EXIF rotation while decoding. Without it the
    // canvas draws the raw sensor pixels and drops the orientation flag, so a
    // photo held upright uploads on its side and the build has nothing left to
    // correct it with. Portrait phone photos were going to the site sideways.
    bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    } as unknown as ImageBitmapOptions);
  } catch {
    throw new UnreadableImage(file);
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    // already small enough, and small in bytes: leave it exactly as it is
    // already small enough in both dimensions and bytes: send it untouched, so
    // its EXIF survives and the build rotates it
    if (scale === 1 && file.size <= MAX_UPLOAD_BYTES) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } finally {
    bitmap.close?.();
  }
}

type Draft = { full_name: string; measurements: Measurements };

type PublishStatus = {
  phase: "idle" | "starting" | "building" | "queued" | "slow" | "done" | "error";
  message?: string;
  /** The raw reason, behind "Details". */
  detail?: string;
  /** When it started (or finished, once done), for "since 14:02". */
  at?: number;
};

/** A publish being waited on, kept so a reload (or another visit) picks it up again. */
type PublishJob = { target: number; started: boolean; since: number; fp?: string; hidden?: boolean };
const PUBLISH_KEY = "np-website-publish";
/**
 * What the public site looked like at the last published version. The board's
 * version also moves for things the site never shows (the spoke and shot
 * dates, Pending people), so comparing what the site shows is what tells us
 * whether there is anything to publish.
 */
const PUBLISHED_FP_KEY = "np-website-published-fp";

function readJSON<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function writeJSON(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
/** Phone width, the same line the shared styles use. */
const PHONE = "(max-width: 639.98px)";
function useIsPhone() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(PHONE);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE).matches,
    () => false
  );
}

/** The time now, for stamping publish events (only ever called from handlers and timers). */
const nowMs = () => Date.now();
const clock = (t: number) => new Date(t).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });

/**
 * Orders sent as the page closed. Those saves can land after the next page's
 * first load, which then showed (and could re-save) the old order. The next
 * page shows them until the server has caught up.
 */
const FLUSHED_KEY = "np-website-flushed";
const FLUSHED_FOR = 8000;
type Flushed = { at: number; board?: string[]; photos?: Record<string, string[]>; removed?: string[] };

/** Where people were on the board when moved to Pending, so going live puts them back there. */
const POSITIONS_KEY = "np-website-last-positions";
function readPositions(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(POSITIONS_KEY) || "{}");
  } catch {
    return {};
  }
}
function rememberPosition(slug: string, index: number) {
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify({ ...readPositions(), [slug]: index }));
  } catch {}
}
function lastPosition(slug: string): number | undefined {
  const v = readPositions()[slug];
  return typeof v === "number" && v >= 0 ? v : undefined;
}

/** True when one detail in the editor is different from what is saved ("81" and "81cm" are the same). */
function fieldChanged(f: (typeof MEASUREMENT_FIELDS)[number], d: Draft, m: Model) {
  const was = m.measurements?.[f.key] || "";
  const now = (d.measurements[f.key] || "").trim();
  return f.cm ? stripCm(was) !== stripCm(now) : was.trim() !== now;
}

/** True when the editor holds something different from what is saved. */
function isDraftChanged(d?: Draft, m?: Model) {
  if (!d || !m) return false;
  if (d.full_name.trim() !== (m.full_name || "").trim()) return true;
  return MEASUREMENT_FIELDS.some((f) => fieldChanged(f, d, m));
}

const DRAFTS_KEY = "np-website-drafts";

/** Details that were being edited when the page last went (a reload), as they were. */
function readStoredDrafts(): Record<string, Draft> {
  if (typeof window === "undefined") return {};
  try {
    const v = JSON.parse(sessionStorage.getItem(DRAFTS_KEY) || "{}");
    const out: Record<string, Draft> = {};
    for (const [slug, d] of Object.entries(v && typeof v === "object" ? v : {})) {
      const draft = d as Draft;
      if (typeof draft?.full_name === "string" && draft.measurements && typeof draft.measurements === "object") out[slug] = draft;
    }
    return out;
  } catch {
    return {};
  }
}

/** Where the page shows below the bars that stay at the top as you scroll. */
function coveredTop() {
  let bottom = 0;
  // top to bottom: each bar counts if it's stuck against the one above it
  for (const el of document.querySelectorAll<HTMLElement>("header, [data-sticky-bar]")) {
    if (getComputedStyle(el).position !== "sticky") continue;
    const box = el.getBoundingClientRect();
    if (box.top <= bottom + 1) bottom = Math.max(bottom, box.bottom);
  }
  return bottom;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** How long a removed photo can be brought back before it is deleted. A little longer than the toast. */
const REMOVE_DELAY = 8000;

export default function WebsitePage() {
  const [authed, setAuthed] = useState(false);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  /**
   * What the board shows: the tab, the search, Needs attention and who is open,
   * kept in the address and in history (see useBoardView), so Back closes the
   * person opened last before it goes back a tab or leaves, and a reload or coming
   * back from another page lands where you were.
   *
   * Several people can be open at once, and each stays open until it is
   * closed deliberately. Opening one used to close the last, which made
   * comparing two people or uploading to both impossible. Each tab keeps its
   * own: switching to Pending and back finds the same people open.
   */
  /** Signings hidden on this visit, so showing one again can put it straight back. */
  const hiddenHere = useRef(new Map<string, { signing: NewSigning; at: number }>());
  /** People being moved and signings being added, each shown busy on its own row. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const markBusy = (id: string, on: boolean) =>
    setBusy((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const [dirtyLocal, setDirtyLocal] = useState(false);
  /** Where a publish is up to. Shown in the header on every screen size. */
  const [pub, setPub] = useState<PublishStatus>({ phase: "idle" });
  const [showPublishDetail, setShowPublishDetail] = useState(false);
  /** The note under a queued or building publish, put away with ×. The spinner stays. */
  const [publishNoteHidden, setPublishNoteHidden] = useState(false);
  /**
   * On phones the publish note sits at the top of the page rather than in the
   * sticky header, where a long wait or error took a fifth of the screen.
   */
  const isPhone = useIsPhone();
  const publishNoteSpot = useRef<HTMLDivElement>(null);
  /** "Find a person": narrows the current tab by name. */
  const searchRef = useRef<HTMLInputElement>(null);
  const [newSignings, setNewSignings] = useState<NewSigning[]>([]);
  const toast = useToast();
  /** A row marked for a moment: red when its change didn't save. */
  const [flash, setFlash] = useState<{ slug: string; tone: "error" | "note" } | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  /** The last upload problem for each person, shown under their photos. */
  const [uploadNotes, setUploadNotes] = useState<Record<string, string>>({});
  /**
   * Details being edited, one working copy per person, so opening a second
   * editor never throws away what was typed in the first. Kept for the tab's
   * session too, so a reload (or the browser dropping the page) doesn't lose them.
   */
  const [drafts, setDrafts] = useState<Record<string, Draft>>(readStoredDrafts);
  /** Of the details being edited, the ones that differ from what's saved. */
  const unsaved = useMemo(
    () => (manifest ? Object.keys(drafts).filter((s) => isDraftChanged(drafts[s], manifest.models[s])) : []),
    [drafts, manifest]
  );
  /** Asks before a Back that would close someone with unsaved details (set further down). */
  const askBackRef = useRef<(slugs: string[]) => void>(() => {});
  const { view, setView, finishBack, keepView, restoreForward } = useBoardView(!!manifest, {
    unsaved,
    ask: (slugs) => askBackRef.current(slugs),
  });
  const open = useMemo(() => new Set(view.open), [view.open]);
  const { tab, attention: onlyOverdue, q: query } = view;
  const [savingDetails, setSavingDetails] = useState<string | null>(null);
  /** Photos currently uploading, shown straight away so the wait is visible. */
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  /** Whose photo is showing full size, and which one. */
  const [viewing, setViewing] = useState<{ slug: string; index: number } | null>(null);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  // Every upload on the page goes through one chain. Uploads used to be
  // serialised per press, which was enough when only one person could be open;
  // with several open it was easy to start two batches at once, and two
  // concurrent writes then fight over the board version.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const poll = useRef<number | null>(null);
  const dragPhoto = useRef<{ slug: string; file: string } | null>(null);
  /** Where a dragged photo would land, for the line between photos. */
  const [photoDrop, setPhotoDrop] = useState<{ slug: string; file: string; side: "before" | "after" } | null>(null);
  /**
   * Photos removed on screen but not yet deleted, so Undo can bring them back.
   * The delete goes through after REMOVE_DELAY, or straight away if the page is closed.
   * undoToast is the "Removed a photo · Undo" message, closed when the page goes.
   */
  const removals = useRef(new Map<string, { slug: string; file: string; timer: number; undoToast: number }>());
  /** The board as it is now, for actions that run later (Undo) and must not use an old copy. */
  const latestManifest = useRef<Manifest | null>(null);
  const latestView = useRef(view);
  const latestDrafts = useRef(drafts);
  useEffect(() => {
    latestManifest.current = manifest;
    latestView.current = view;
    latestDrafts.current = drafts;
  });

  /** Why the board didn't load: a plain sentence, plus the technical text for Details. */
  const [loadError, setLoadError] = useState<{ message: string; detail?: string } | null>(null);

  // ---- saving ----
  //
  // Every change to the board goes through one queue, in the order it was made.
  // Each used to fire its own request in parallel; they finished out of order,
  // the last one to land won, and the screen showed an order that was never
  // saved. Rapid moves (arrow taps) are also collapsed into one save.
  const writeChain = useRef<Promise<unknown>>(Promise.resolve());
  const writesInFlight = useRef(0);
  /** Goes up on every change made on this screen, so a slow reload never paints over it. */
  const changeStamp = useRef(0);
  const boardDraft = useRef<string[] | null>(null);
  /** Who was moved last, to mark their row if the new order doesn't save. */
  const boardMoved = useRef<string | null>(null);
  const boardTimer = useRef<number | undefined>(undefined);
  const photoDrafts = useRef(new Map<string, string[]>());
  const photoTimers = useRef(new Map<string, number>());
  /** Orders sent and not yet answered, so a reload that lands first doesn't undo them on screen. */
  const boardSending = useRef<string[] | null>(null);
  const photosSending = useRef(new Map<string, string[]>());
  /** Counts loads as they start, so an uploaded photo's tile knows which reload will have it. */
  const loadSeq = useRef(0);
  /** Photos uploaded from this screen ("slug/file"), so they aren't mistaken for someone else's change. */
  const uploadedHere = useRef(new Set<string>());
  /** Orders the last page sent as it closed (see FLUSHED_KEY), until the server has them. */
  const flushed = useRef<Flushed | null>(null);

  /** A manifest with any photos waiting out their Undo taken out. */
  const withoutRemovals = useCallback((m: Manifest): Manifest => {
    if (removals.current.size === 0) return m;
    const models = { ...m.models };
    for (const { slug, file } of removals.current.values()) {
      if (models[slug]) models[slug] = { ...models[slug], photos: models[slug].photos.filter((p) => p !== file) };
    }
    return { ...m, models };
  }, []);

  /**
   * The server's board with this screen's own changes laid over it: orders
   * waiting to save or on their way, and photos waiting out their Undo. A
   * reload can land before a save does, and used to paint the old order back.
   */
  const withLocal = useCallback(
    (m: Manifest): Manifest => {
      const out = withoutRemovals(m);
      const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((s) => b.includes(s));
      // Sent as the last page closed and maybe not saved yet: show it until the server agrees.
      const f = flushed.current && Date.now() - flushed.current.at < FLUSHED_FOR ? flushed.current : null;
      if (f?.board) {
        if (sameList(f.board, out.board)) f.board = undefined; // saved: nothing left to show
        else if (sameSet(f.board, out.board)) out.board = f.board;
      }
      if (f?.removed?.length) {
        out.models = { ...out.models };
        for (const key of f.removed) {
          const [slug, file] = key.split("/");
          const model = out.models[slug];
          if (model?.photos.includes(file)) out.models[slug] = { ...model, photos: model.photos.filter((p) => p !== file) };
        }
      }
      const board = boardDraft.current ?? boardSending.current;
      if (board && sameSet(board, out.board)) out.board = board;
      const photoOrders = new Map([
        ...Object.entries(f?.photos || {}),
        ...photosSending.current,
        ...photoDrafts.current,
      ]);
      if (photoOrders.size) {
        out.models = { ...out.models };
        for (const [slug, order] of photoOrders) {
          const model = out.models[slug];
          if (!model) continue;
          // the same rule the server uses: the order given, then anything it didn't mention
          const known = new Set(model.photos);
          const next = order.filter((p) => known.has(p));
          for (const p of model.photos) if (!next.includes(p)) next.push(p);
          out.models[slug] = { ...model, photos: next };
        }
      }
      return out;
    },
    [withoutRemovals]
  );

  const loadAgain = useRef<(o?: { force?: boolean }) => Promise<void>>(async () => {});
  const load = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    const stamp = changeStamp.current;
    const seq = ++loadSeq.current;
    let res: Response;
    try {
      res = await fetch("/api/admin/website", { cache: "no-store" });
    } catch {
      setLoadError({ message: "Couldn't reach the server. Check your connection and try again." });
      return;
    }
    // Only a 401 means "log in". Anything else is a real fault and must say so,
    // rather than showing a login box that makes a working password look wrong.
    if (res.status === 401) {
      window.location.replace("/admin?next=/admin/website");
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const raw: string = err.detail || err.error || "";
      setLoadError({
        message: "Couldn't load the board. Nothing has changed.",
        detail: raw ? `${raw} (${res.status})` : `The server answered ${res.status}.`,
      });
      return;
    }
    const data = await res.json();
    // The server's board matches the live site: remember what the site shows,
    // so a later change that the site never shows isn't called unpublished.
    const m: Manifest | undefined = data.manifest;
    if (m && m.version === m.published_version) {
      writeJSON(PUBLISHED_FP_KEY, { version: m.version, fp: publicFingerprint(m) });
    }
    // Something was changed on screen while this was loading: keep the screen.
    // The change's own save brings the board back in line.
    const busyNow =
      writesInFlight.current > 0 || boardDraft.current !== null || photoDrafts.current.size > 0;
    if (changeStamp.current !== stamp) {
      // Changed while this was on its way, so this copy is already out of date.
      // A forced reload (putting a failed change back) tries again once things settle.
      if (force) void writeChain.current.then(() => loadAgain.current({ force: true }));
      return;
    }
    if (!force && busyNow) return;
    setLoadError(null);
    setManifest(withLocal(data.manifest));
    setUrls(data.urls || {});
    setNewSignings(data.newSignings || []);
    setAuthed(true);
    // Uploaded photos are on the board now, with their links: their faded tiles can go.
    setPendingPhotos((p) => {
      if (!p.some((x) => x.savedSeq !== undefined && x.savedSeq < seq)) return p;
      return p.filter((x) => {
        if (x.savedSeq === undefined || x.savedSeq >= seq) return true;
        URL.revokeObjectURL(x.preview);
        return false;
      });
    });
  }, [withLocal]);

  useEffect(() => {
    loadAgain.current = load;
  }, [load]);

  useEffect(() => {
    // Saves sent as the last page closed may not have landed yet. Show them,
    // and look again shortly, then once more after they would have landed.
    if (!flushed.current) {
      try {
        const raw = sessionStorage.getItem(FLUSHED_KEY);
        sessionStorage.removeItem(FLUSHED_KEY);
        const f = raw ? (JSON.parse(raw) as Flushed) : null;
        if (f && typeof f.at === "number" && Date.now() - f.at < FLUSHED_FOR) flushed.current = f;
      } catch {}
    }
    const timers: number[] = [];
    const f = flushed.current;
    if (f) {
      timers.push(window.setTimeout(() => void load({ force: true }), 1500));
      timers.push(
        window.setTimeout(() => {
          flushed.current = null;
          void load({ force: true });
        }, Math.max(2000, FLUSHED_FOR - (Date.now() - f.at) + 500))
      );
    }
    load();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [load]);

  // the photo links are signed and expire after an hour, so a tab left open
  // would fill with broken images. refresh on return, and on a slow timer.
  useEffect(() => {
    if (!authed) return;
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    const t = setInterval(() => load(), 40 * 60 * 1000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(t);
    };
  }, [authed, load]);

  // Escape closes everyone open on this tab. Nothing else does: clicking another
  // person, or anywhere on the page, leaves open panels exactly as they were.
  // People open on the other tab stay open for when you go back to it.
  useEffect(() => {
    if (open.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      // the details editor, the date picker and dialogs take Escape for themselves
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const m = latestManifest.current;
      const v = latestView.current;
      const here = new Set((v.tab === "live" ? m?.board : m?.waiting) || []);
      const closing = v.open.filter((s) => here.has(s));
      if (closing.length) closePeopleRef.current(closing);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // "/" jumps to "Find a person", as in most tools with a search box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || shouldIgnoreHotkey(e)) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** Open someone (a new history entry, so Back closes them) or close them. */
  const toggleOpen = (slug: string) => {
    if (open.has(slug)) closePeople([slug]);
    else setView({ open: [...view.open, slug] }, { push: true });
  };
  /** Close these people, asking first if any of them has details typed but not saved. */
  const closePeople = (slugs: string[]) => {
    const close = () => {
      // One closed from its row keeps that row where it is; closing everyone keeps the
      // row you were looking at, so a long panel closing never drops you somewhere else.
      holdPlace(slugs.length === 1 ? slugs[0] : undefined);
      setView({ open: latestView.current.open.filter((s) => !slugs.includes(s)) }, { closed: slugs });
    };
    if (!unsavedAmong(slugs).length) close();
    else
      void discardEdits(slugs).then((ok) => {
        if (!ok) return;
        // As if they'd been closed with nothing to ask: Forward goes on to whoever was opened after.
        restoreForward();
        close();
      });
  };
  const closePeopleRef = useRef(closePeople);
  useEffect(() => {
    closePeopleRef.current = closePeople;
  });

  /**
   * A row to keep still on screen through the next change (people closing, the search
   * clearing), so the page never jumps out from under you. A slug keeps that row (if
   * it's on screen); undefined keeps whichever row is at the top of the screen.
   */
  const placeHold = useRef<{ slug: string; top: number; at: number; focus?: boolean } | null>(null);
  const holdPlace = (slug?: string | null) => {
    placeHold.current = null;
    if (slug === null) return;
    const top = coveredTop();
    const rows = [...document.querySelectorAll<HTMLElement>("[data-model]")];
    const el = slug
      ? rows.find((r) => r.dataset.model === slug)
      : rows.find((r) => r.getBoundingClientRect().bottom > top + 1);
    if (!el) return;
    const box = el.getBoundingClientRect();
    if (box.bottom <= top || box.top >= window.innerHeight) return;
    placeHold.current = { slug: el.dataset.model!, top: Math.max(box.top, top), at: performance.now() };
  };
  /** For a row about to leave the list: the row after it takes its place on screen. */
  const holdPlaceOf = (slug: string) => {
    placeHold.current = null;
    const rows = [...document.querySelectorAll<HTMLElement>("[data-model]")];
    const i = rows.findIndex((r) => r.dataset.model === slug);
    const next = rows[i + 1];
    if (i < 0 || !next) return;
    const top = coveredTop();
    const box = rows[i].getBoundingClientRect();
    if (box.bottom <= top || box.top >= window.innerHeight) return;
    placeHold.current = { slug: next.dataset.model!, top: Math.max(box.top, top), at: performance.now(), focus: true };
  };
  useLayoutEffect(() => {
    const hold = placeHold.current;
    if (!hold) return;
    placeHold.current = null;
    if (performance.now() - hold.at > 1500) return;
    const el = document.querySelector<HTMLElement>(`[data-model="${CSS.escape(hold.slug)}"]`);
    if (!el) return;
    const d = el.getBoundingClientRect().top - hold.top;
    if (Math.abs(d) >= 1) window.scrollBy(0, d);
    // The button you pressed left with its row: carry on from the person who took its place.
    const active = document.activeElement;
    if (hold.focus && (!active || active === document.body)) {
      el.querySelector<HTMLElement>(`[aria-controls="panel-${CSS.escape(hold.slug)}"]`)?.focus({ preventScroll: true });
    }
  });
  /** Up and down on a name go to the person above or below, kept clear of the bars at the top. */
  const stepPerson = (from: HTMLElement, key: string) => {
    const names = [...document.querySelectorAll<HTMLElement>('#board-panel [aria-controls^="panel-"]')];
    const i = names.indexOf(from);
    const to = names[key === "Home" ? 0 : key === "End" ? names.length - 1 : i + (key === "ArrowUp" ? -1 : 1)];
    if (i < 0 || !to || to === from) return;
    to.focus({ preventScroll: true });
    const box = (to.closest<HTMLElement>("[data-model] > div") ?? to).getBoundingClientRect();
    const top = coveredTop();
    if (box.top < top - 1) window.scrollBy(0, box.top - top - 8);
    else if (box.bottom > window.innerHeight - 8) window.scrollBy(0, box.bottom - window.innerHeight + 8);
  };
  /** The person you were on: the row you're in, else someone open on screen. */
  const personInView = () => {
    const inRow = document.activeElement?.closest<HTMLElement>("[data-model]");
    if (inRow) return inRow.dataset.model!;
    const top = coveredTop();
    const seen = [...document.querySelectorAll<HTMLElement>("[data-model]")].find((r) => {
      if (!latestView.current.open.includes(r.dataset.model!)) return false;
      const box = r.getBoundingClientRect();
      return box.bottom > top && box.top < window.innerHeight;
    });
    return seen?.dataset.model ?? null;
  };
  /** Clearing the search (or Needs attention) keeps the person you were on in view. */
  const showEveryone = (patch: { q?: string; attention?: boolean }) => {
    holdPlace(personInView());
    setView(patch);
  };

  // Someone closed while you were in their panel (Back, Escape): you land on their name,
  // not at the top of the page.
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    const before = wasOpen.current;
    wasOpen.current = open;
    const closed = [...before].filter((s) => !open.has(s));
    if (!closed.length) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document
      .querySelector<HTMLElement>(`[aria-controls="panel-${CSS.escape(closed[closed.length - 1])}"]`)
      ?.focus({ preventScroll: true });
  }, [open]);

  /*
   * The bars that stay at the top as you scroll: the site's header, then the tabs, then
   * the name of whoever's panel you're in. Their heights go into CSS variables, so each
   * one sits just under the one above, on every screen size.
   */
  const mainRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const searchRowRef = useRef<HTMLDivElement>(null);
  const boardShown = !!manifest;
  useLayoutEffect(() => {
    const main = mainRef.current;
    const tabs = tabsRef.current;
    if (!main || !tabs) return;
    const header = document.querySelector("header");
    const measure = () => {
      const h = header && getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().height : 0;
      main.style.setProperty("--np-top", `${Math.round(h)}px`);
      main.style.setProperty("--np-sticky", `${Math.round(h + tabs.getBoundingClientRect().height)}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (header) ro.observe(header);
    ro.observe(tabs);
    return () => ro.disconnect();
  }, [boardShown]);
  /** The search row has scrolled away under the bars: the tabs then show what's narrowing the list. */
  const [searchAway, setSearchAway] = useState(false);
  useEffect(() => {
    if (!boardShown) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const row = searchRowRef.current;
      setSearchAway(!!row && row.getBoundingClientRect().bottom <= coveredTop());
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [boardShown]);

  /** The last click on a move arrow, so a quick second click in the same spot moves the same person again. */
  const lastArrow = useRef<{ slug: string; dir: -1 | 1; x: number; y: number; at: number } | null>(null);
  const arrowClick = (slug: string, dir: -1 | 1, e: React.MouseEvent) => {
    // The row moves under the pointer, so a double click used to land on whoever took its place.
    const last = lastArrow.current;
    const now = performance.now();
    const again =
      e.detail > 0 && !!last && last.slug !== slug && last.dir === dir && now - last.at < 1500 &&
      Math.abs(e.clientX - last.x) < 6 && Math.abs(e.clientY - last.y) < 6;
    const who = again ? last!.slug : slug;
    lastArrow.current = e.detail > 0 ? { slug: who, dir, x: e.clientX, y: e.clientY, at: now } : null;
    move(who, dir);
    if (again) document.getElementById(`${dir < 0 ? "up" : "down"}-${who}`)?.focus({ preventScroll: true });
  };

  const confirm = useConfirm();
  /** Of these people, the ones with details typed but not saved. */
  const unsavedAmong = (slugs: string[]) =>
    slugs.filter((s) => isDraftChanged(latestDrafts.current[s], latestManifest.current?.models[s]));
  /**
   * Before closing someone (or their editor) with details typed but not saved: ask, and
   * on yes throw the typing away. False: keep editing.
   */
  const discardEdits = async (slugs: string[]) => {
    const changed = unsavedAmong(slugs);
    if (!changed.length) return true;
    const names = changed.map(nameOf);
    const who = names.length === 1 ? `${names[0]}'s` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}'s`;
    const ok = await confirm({
      title: "Discard your changes?",
      body: `What you changed in ${who} details won't be saved.`,
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      danger: true,
    });
    if (!ok) {
      // Its entry took the place of any entries ahead: put them back, so Forward still works.
      restoreForward();
      return false;
    }
    setDrafts((d) => {
      const next = { ...d };
      for (const s of changed) delete next[s];
      return next;
    });
    // While unsaved, Back had a step of its own that asks: let it go first.
    await overlaysClosed();
    return true;
  };
  const discardEditsRef = useRef(discardEdits);
  useEffect(() => {
    discardEditsRef.current = discardEdits;
  });
  /**
   * Back would close someone with details typed but not saved (or leave the board): ask.
   * Discard and the Back goes ahead; Keep editing and you stay where you are. A second
   * Back pressed straight after the first leaves the question up.
   */
  const askingBack = useRef(false);
  const askBack = (slugs: string[]) => {
    if (askingBack.current) return;
    askingBack.current = true;
    const at = Date.now();
    // A click (Keep editing) or Escape answers it; Back closes it with neither.
    let answered = false;
    const note = (e: Event) => {
      if (e.type === "click" || (e as KeyboardEvent).key === "Escape") answered = true;
    };
    document.addEventListener("click", note, true);
    document.addEventListener("keydown", note, true);
    const ask = () =>
      void discardEdits(slugs).then((ok) => {
        // Closed by a Back within a moment of asking: a second Back right behind the first,
        // not an answer. Still asking.
        if (!ok && !answered && Date.now() - at < 600 && window.location.pathname === "/admin/website") return ask();
        document.removeEventListener("click", note, true);
        document.removeEventListener("keydown", note, true);
        askingBack.current = false;
        if (ok) finishBack();
        else keepView();
      });
    ask();
  };
  useEffect(() => {
    askBackRef.current = askBack;
  });
  /** After the editor closes, back to its Edit details (unless you've moved on). */
  const focusEdit = (slug: string) =>
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !document.getElementById(`panel-${slug}`)?.contains(active)) return;
      document.getElementById(`edit-${slug}`)?.focus({ preventScroll: true });
    }, 0);


  /** Change the board on screen straight away. Its save follows. */
  const applyLocal = (fn: (m: Manifest) => Manifest) => {
    changeStamp.current++;
    // A change made here is newer than anything the last page sent as it closed.
    flushed.current = null;
    try {
      sessionStorage.removeItem(FLUSHED_KEY);
    } catch {}
    setManifest((m) => (m ? fn(m) : m));
  };

  const nameOf = (slug: string) => manifest?.models[slug]?.full_name || slug;

  const flashRow = (slug: string, tone: "error" | "note" = "error") => {
    setFlash({ slug, tone });
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 2400);
  };

  /** Run writes one after another, in the order they were made. */
  const enqueueWrite = <T,>(fn: () => Promise<T>): Promise<T> => {
    writesInFlight.current++;
    const run = writeChain.current.then(fn);
    writeChain.current = run
      .catch(() => {})
      .finally(() => {
        writesInFlight.current--;
      });
    return run;
  };

  /** Reload once everything queued has finished, so the screen shows what is really saved. */
  const reloadWhenIdle = (force = false) => {
    void writeChain.current.then(() => load({ force }));
  };

  /** A save went through: the board on the server has moved on from the live site. */
  const noteWrite = (server?: Manifest) => {
    setDirtyLocal(true);
    if (server) {
      setManifest((m) =>
        m ? { ...m, version: server.version, published_version: server.published_version } : m
      );
    }
  };

  type SaveResult =
    | { ok: true; manifest?: Manifest; added?: { slug: string; photos: number; found: number } }
    | { ok: false; status: number; message: string };

  /** One PATCH. Turns any failure into a short sentence a person can act on. */
  const sendPatch = async (body: Record<string, unknown>): Promise<SaveResult> => {
    let res: Response;
    try {
      res = await fetch("/api/admin/website", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      return { ok: false, status: 0, message: "Check your connection and try again." };
    }
    if (res.status === 401) {
      window.location.replace("/admin?next=/admin/website");
      return { ok: false, status: 401, message: "You've been signed out." };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const server = typeof data.error === "string" ? data.error : "";
      const message =
        res.status === 409
          ? "Someone else was saving at the same time."
          : res.status < 500 && server && !looksTechnical(server)
          ? server
          : "Try again in a moment.";
      return { ok: false, status: res.status, message };
    }
    return { ok: true, manifest: data.manifest, added: data.added };
  };

  /**
   * Save one change through the queue. If it fails, say so where it can be
   * seen (a toast at the bottom, not a banner off the top of the page), mark
   * the row it belongs to, and put the screen back to what is really saved.
   * `replaces` is the toast that announced the change ("X hidden · Undo"): it
   * goes when the failure shows, so the two don't contradict each other.
   */
  const save = (
    body: Record<string, unknown>,
    opts: { failed: string; slug?: string; retry?: () => void; replaces?: number }
  ) =>
    enqueueWrite(async () => {
      const r = await sendPatch(body);
      if (r.ok) {
        noteWrite(r.manifest);
        return r;
      }
      if (opts.replaces !== undefined) toast.dismiss(opts.replaces);
      toast(`${opts.failed} ${r.message}`, {
        tone: "error",
        ...(opts.retry ? { action: { label: "Retry", onClick: opts.retry } } : {}),
      });
      if (opts.slug) flashRow(opts.slug);
      reloadWhenIdle(true);
      return r;
    });


  // ---- board order ----

  /** Save the live order. Taps in quick succession become one save. */
  const queueBoard = (next: string[], delay = 400, moved?: string) => {
    boardDraft.current = next;
    if (moved) boardMoved.current = moved;
    window.clearTimeout(boardTimer.current);
    boardTimer.current = window.setTimeout(flushBoard, delay);
  };

  const flushBoard = () => {
    window.clearTimeout(boardTimer.current);
    boardTimer.current = undefined;
    const sent = boardDraft.current;
    if (!sent) return Promise.resolve();
    boardDraft.current = null;
    const moved = boardMoved.current;
    boardMoved.current = null;
    return enqueueWrite(async () => {
      boardSending.current = sent;
      const r = await sendPatch({ board: sent });
      boardSending.current = null;
      if (!r.ok) {
        if (moved) flashRow(moved);
        toast(`Couldn't save the new order. ${r.message}`, {
          tone: "error",
          action: {
            label: "Retry",
            onClick: () => {
              applyLocal((m) => ({ ...m, board: sent }));
              queueBoard(sent, 0);
            },
          },
        });
        reloadWhenIdle(true);
        return;
      }
      noteWrite(r.manifest);
      // A newer order is already on its way, and it will check again.
      if (boardDraft.current || !r.manifest) return;
      const server = r.manifest;
      if (!sameList(server.board, sent)) {
        setManifest((m) => (m ? { ...m, board: server.board, waiting: server.waiting } : m));
        toast("The order changed elsewhere, so the board has been refreshed.");
      }
    });
  };

  /** Move a name up or down. */
  const move = (slug: string, dir: -1 | 1) => {
    // Ordering is only meaningful against the full board. With a filter on,
    // positions in the visible list do not map to positions on the site.
    if (onlyOverdue || query.trim() || tab !== "live" || !manifest) return;
    const next = [...manifest.board];
    const i = next.indexOf(slug);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    applyLocal((m) => ({ ...m, board: next }));
    queueBoard(next, 400, slug);
  };

  /**
   * Move someone between Live and Pending. Nothing is lost either way, so it
   * happens straight away with an Undo rather than behind a confirm box.
   * Going live puts them back where they last were on the board, if we know;
   * otherwise at the end.
   */
  const setLive = async (slug: string, live: boolean, opts: { at?: number; quiet?: boolean } = {}) => {
    // The board as it is now, not as it was when this was set up: Undo runs
    // from a toast made earlier, and anything moved since must stay moved.
    const current = latestManifest.current ?? manifest;
    if (!current) return;
    // Any order still waiting to save goes first, so it isn't checked against
    // a board that has already lost (or gained) this person.
    void flushBoard();
    const was = current.board;
    const wasAt = was.indexOf(slug);
    const without = was.filter((x) => x !== slug);
    let board: string[] | undefined;
    if (live) {
      const at = opts.at ?? lastPosition(slug);
      board = [...without];
      board.splice(at === undefined ? board.length : Math.min(at, board.length), 0, slug);
    } else if (wasAt >= 0) {
      rememberPosition(slug, wasAt);
    }
    markBusy(slug, true);
    // Their row leaves this tab: the one under it takes its place on screen, so you
    // carry on from where you were.
    holdPlaceOf(slug);
    applyLocal((m) => ({
      ...m,
      board: live ? board! : m.board.filter((x) => x !== slug),
      // in the order the server keeps Pending (by name), so the list doesn't shuffle when it reloads
      waiting: live
        ? (m.waiting || []).filter((x) => x !== slug)
        : [...(m.waiting || []).filter((x) => x !== slug), slug].sort(),
    }));
    const r = await save(
      live ? { slug, live, board } : { slug, live },
      { failed: live ? `Couldn't make ${nameOf(slug)} live.` : `Couldn't move ${nameOf(slug)} to Pending.`, slug }
    );
    markBusy(slug, false);
    if (!r.ok) return;
    reloadWhenIdle();
    if (opts.quiet) return;
    const pos = board ? board.indexOf(slug) + 1 : 0;
    toast(
      <span className="flex items-center gap-2">
        <span className="min-w-0">
          {live ? `${nameOf(slug)} is live, at number ${pos} of ${board!.length}` : `${nameOf(slug)} moved to Pending`}
        </span>
        <button
          type="button"
          onClick={(e) => {
            // the toast (and its Undo) stays
            e.stopPropagation();
            showPerson(slug);
          }}
          className="-my-1 h-7 shrink-0 rounded-full px-3 font-medium text-white hover:bg-white/15 focus-visible:outline-white"
        >
          Show
        </button>
      </span>,
      {
        // the same person again replaces this, rather than stacking up
        key: `status-${slug}`,
        action: {
          label: "Undo",
          onClick: () => void (live ? setLive(slug, false, { quiet: true }) : setLive(slug, true, { at: wasAt, quiet: true })),
        },
      }
    );
  };

  /**
   * Take you to someone where they are now (after Make live or Move to Pending), open.
   * A new history entry: Back returns you to where you were.
   */
  const showPerson = (slug: string) => {
    const m = latestManifest.current;
    const where = m?.board.includes(slug) ? "live" : m?.waiting?.includes(slug) ? "waiting" : null;
    if (!where) return;
    const v = latestView.current;
    setView(
      { tab: where, q: "", attention: false, open: v.open.includes(slug) ? v.open : [...v.open, slug] },
      { push: true }
    );
    revealRow.current = slug;
    flashRow(slug, "note");
  };
  /** A row to bring on screen (under the bars at the top) once it's there. */
  const revealRow = useRef<string | null>(null);
  useLayoutEffect(() => {
    const slug = revealRow.current;
    if (!slug) return;
    const el = document.querySelector<HTMLElement>(`[data-model="${CSS.escape(slug)}"]`);
    if (!el) return;
    revealRow.current = null;
    const top = el.getBoundingClientRect().top - coveredTop() - 8;
    window.scrollBy(0, top);
    document.querySelector<HTMLElement>(`[aria-controls="panel-${CSS.escape(slug)}"]`)?.focus({ preventScroll: true });
  });

  /**
   * Bring a signed registration across into Pending. It can take a few seconds
   * (the photos are copied), so the row says so, and afterwards the new person
   * is opened in Pending with a note of how many photos came across.
   */
  const addPerson = async (n: NewSigning) => {
    if (busy.has(n.id)) return;
    markBusy(n.id, true);
    const r = await save({ createFromSubmission: n.id }, { failed: `Couldn't add ${n.name}.` });
    markBusy(n.id, false);
    if (!r.ok) return;
    const added = r.added;
    setNewSignings((cur) => cur.filter((x) => x.id !== n.id));
    if (r.manifest) setManifest(withLocal(r.manifest));
    if (added) {
      // In Pending, opened alongside anyone else open there (anyone just added, so two at once are both in view)
      setView(
        { tab: "waiting", attention: false, q: "", open: [...latestView.current.open.filter((s) => s !== added.slug), added.slug] },
        { push: true }
      );
      flashRow(added.slug, "note");
      window.setTimeout(() => {
        document.querySelector(`[data-model="${CSS.escape(added.slug)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
      }, 50);
      const photos =
        added.found === 0
          ? "No photos came across, so add some before making them live."
          : added.photos === added.found
          ? `${plural(added.photos, "photo")} came across.`
          : `${added.photos} of ${added.found} photos came across.`;
      toast(`Added ${n.name} to Pending. ${photos}`, {
        action: {
          label: "Undo",
          onClick: () =>
            void enqueueWrite(async () => {
              const res = await fetch(`/api/admin/website?slug=${encodeURIComponent(added.slug)}`, { method: "DELETE" }).catch(
                () => null
              );
              if (!res?.ok) toast(`Couldn't undo adding ${n.name}. Try again in a moment.`, { tone: "error" });
              else noteWrite();
            }).then(() => reloadWhenIdle(true)),
        },
      });
    } else setView({ tab: "waiting", attention: false, q: "" }, { push: true });
    reloadWhenIdle(true);
  };

  /**
   * Stop offering a signing (already on the site under another name, or not
   * going ahead). It goes at once, with an Undo that brings it straight back.
   */
  const dismissSigning = async (n: NewSigning) => {
    const at = newSignings.findIndex((x) => x.id === n.id);
    hiddenHere.current.set(n.name.trim().toLowerCase(), { signing: n, at });
    setNewSignings((cur) => cur.filter((x) => x.id !== n.id));
    applyLocal((m) => ({ ...m, dismissed: [...(m.dismissed || []).filter((d) => d !== n.name), n.name] }));
    const hidden = toast(`${n.name} hidden`, { action: { label: "Undo", onClick: () => void showSigning(n.name) } });
    await save({ dismiss: n.name }, { failed: `Couldn't hide ${n.name}.`, replaces: hidden });
    reloadWhenIdle(true); // saved or not, the list then shows what's really there
  };

  /**
   * Offer a hidden signing again. One hidden on this visit is back in its place
   * at once; one hidden earlier stays under Hidden until the reload brings it.
   */
  const showSigning = async (name: string) => {
    const key = name.trim().toLowerCase();
    const back = hiddenHere.current.get(key);
    hiddenHere.current.delete(key);
    if (back) {
      applyLocal((m) => ({ ...m, dismissed: (m.dismissed || []).filter((d) => d.trim().toLowerCase() !== key) }));
      setNewSignings((cur) => {
        if (cur.some((x) => x.id === back.signing.id)) return cur;
        const next = [...cur];
        next.splice(back.at < 0 ? next.length : Math.min(back.at, next.length), 0, back.signing);
        return next;
      });
    }
    await save({ undismiss: name }, { failed: `Couldn't show ${name} again.` });
    reloadWhenIdle(true);
  };

  /** Put someone at a given place on the board (0 is first). */
  const moveTo = (slug: string, index: number) => {
    if (onlyOverdue || query.trim() || tab !== "live" || !manifest) return;
    const next = manifest.board.filter((s) => s !== slug);
    next.splice(Math.max(0, Math.min(index, next.length)), 0, slug);
    if (sameList(next, manifest.board)) return;
    applyLocal((m) => ({ ...m, board: next }));
    queueBoard(next, 0, slug);
  };

  const {
    listRef: rowListRef,
    dragging: draggingRow,
    line: dropLine,
    rowProps,
    handleProps,
    justDragged,
  } = useRowDrag({
    ids: manifest?.board || [],
    enabled: tab === "live" && !onlyOverdue && !query.trim(),
    onDrop: moveTo,
  });

  // ---- photo order ----

  const setPhotos = (slug: string, photos: string[]) =>
    applyLocal((m) => ({ ...m, models: { ...m.models, [slug]: { ...m.models[slug], photos } } }));

  /** Save one person's photo order. Quick nudges become one save. */
  const queuePhotos = (slug: string, photos: string[], delay = 400) => {
    photoDrafts.current.set(slug, photos);
    window.clearTimeout(photoTimers.current.get(slug));
    photoTimers.current.set(slug, window.setTimeout(() => flushPhotos(slug), delay));
  };

  const flushPhotos = (slug: string) => {
    window.clearTimeout(photoTimers.current.get(slug));
    photoTimers.current.delete(slug);
    const sent = photoDrafts.current.get(slug);
    if (!sent) return Promise.resolve();
    photoDrafts.current.delete(slug);
    return enqueueWrite(async () => {
      photosSending.current.set(slug, sent);
      const r = await sendPatch({ slug, photos: sent });
      photosSending.current.delete(slug);
      if (!r.ok) {
        toast(`Couldn't save the photo order for ${nameOf(slug)}. ${r.message}`, {
          tone: "error",
          action: {
            label: "Retry",
            onClick: () => {
              setPhotos(slug, sent);
              queuePhotos(slug, sent, 0);
            },
          },
        });
        flashRow(slug);
        reloadWhenIdle(true);
        return;
      }
      noteWrite(r.manifest);
      if (photoDrafts.current.has(slug) || !r.manifest?.models[slug]) return;
      const server = withoutRemovals(r.manifest).models[slug].photos;
      if (!sameList(server, sent)) {
        // A photo uploaded from here that the screen doesn't show yet is not someone else's change.
        const others = server.filter((p) => !sent.includes(p) && !uploadedHere.current.has(`${slug}/${p}`));
        const missing = sent.filter((p) => !server.includes(p));
        if (others.length || missing.length || !sameList(server.filter((p) => sent.includes(p)), sent)) {
          setPhotos(slug, server);
          toast(`${nameOf(slug)}'s photos changed elsewhere, so they have been refreshed.`);
        }
      }
    });
  };

  /** Drop a dragged photo before or after another one. */
  const dropPhoto = (slug: string, target: string, side: "before" | "after") => {
    const held = dragPhoto.current;
    dragPhoto.current = null;
    setPhotoDrop(null);
    if (!manifest || !held || held.slug !== slug || held.file === target) return;
    const current = manifest.models[slug].photos;
    const photos = current.filter((p) => p !== held.file);
    photos.splice(photos.indexOf(target) + (side === "after" ? 1 : 0), 0, held.file);
    if (sameList(photos, current)) return;
    setPhotos(slug, photos);
    queuePhotos(slug, photos, 0);
  };

  const setDate = (slug: string, field: "last_check_in" | "last_test_shoot", value: string | null) => {
    if (!manifest) return;
    applyLocal((m) => {
      const next = { ...m.models[slug] };
      if (value) next[field] = value;
      else delete next[field];
      return { ...m, models: { ...m.models, [slug]: next } };
    });
    void save(
      { slug, [field]: value },
      { failed: `Couldn't save the date for ${nameOf(slug)}.`, slug }
    );
  };

  /** S or T on a row: log a chat or a test shoot as today, with an Undo. */
  const stampToday = (slug: string, field: DateField) => {
    if (!manifest) return;
    const before = manifest.models[slug]?.[field];
    const now = today();
    if (before === now) {
      toast(
        field === "last_check_in"
          ? `A chat with ${nameOf(slug)} is already logged for today`
          : `A test shoot for ${nameOf(slug)} is already logged for today`
      );
      return;
    }
    setDate(slug, field, now);
    toast(
      field === "last_check_in"
        ? `Logged a chat with ${nameOf(slug)} today`
        : `Logged a test shoot for ${nameOf(slug)} today`,
      { action: { label: "Undo", onClick: () => setDate(slug, field, before ?? null) } }
    );
  };

  /** Nudge a photo one place earlier or later. */
  const movePhoto = (slug: string, file: string, dir: -1 | 1) => {
    if (!manifest) return;
    const photos = [...manifest.models[slug].photos];
    const i = photos.indexOf(file);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= photos.length) return;
    [photos[i], photos[j]] = [photos[j], photos[i]];
    setPhotos(slug, photos);
    queuePhotos(slug, photos);
  };

  const makeFirst = (slug: string, file: string) => {
    if (!manifest) return;
    const photos = [file, ...manifest.models[slug].photos.filter((p) => p !== file)];
    setPhotos(slug, photos);
    queuePhotos(slug, photos, 0);
  };

  /** Actually delete a removed photo, once its Undo has run out. */
  const commitRemoval = (key: string) => {
    const r = removals.current.get(key);
    if (!r) return;
    window.clearTimeout(r.timer);
    removals.current.delete(key);
    const { slug, file } = r;
    void enqueueWrite(async () => {
      let failed = "";
      try {
        const res = await fetch(`/api/admin/website?slug=${encodeURIComponent(slug)}&file=${encodeURIComponent(file)}`, {
          method: "DELETE",
        });
        if (res.status === 401) {
          window.location.replace("/admin?next=/admin/website");
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          failed =
            res.status < 500 && data.error && !looksTechnical(data.error) ? data.error : "Try again in a moment.";
        }
      } catch {
        failed = "Check your connection and try again.";
      }
      if (!failed) {
        noteWrite();
        return;
      }
      // It's still there, so the reload brings it back on screen.
      toast(`Couldn't remove that photo of ${nameOf(slug)}. ${failed}`, { tone: "error" });
      flashRow(slug);
      reloadWhenIdle(true);
    });
  };

  /**
   * Remove a photo. It goes from the screen at once, with an Undo. The file
   * itself is only deleted once the Undo has had time to run out, because
   * a deleted photo can't be brought back.
   */
  const removePhoto = (slug: string, file: string) => {
    if (!manifest) return;
    const key = `${slug}/${file}`;
    if (removals.current.has(key)) return;
    // Any reorder still waiting goes first, while the photo is still in it.
    void flushPhotos(slug);
    const before = manifest.models[slug].photos;
    const at = before.indexOf(file);
    setPhotos(slug, before.filter((p) => p !== file));
    const timer = window.setTimeout(() => commitRemoval(key), REMOVE_DELAY);
    const undoToast = toast(`Removed a photo of ${nameOf(slug)}`, {
      action: {
        label: "Undo",
        onClick: () => {
          const r = removals.current.get(key);
          if (!r) {
            toast("That photo has already been deleted.", { tone: "error" });
            return;
          }
          window.clearTimeout(r.timer);
          removals.current.delete(key);
          const now = latestManifest.current?.models[slug]?.photos || [];
          const restored = now.filter((p) => p !== file);
          restored.splice(Math.min(at, restored.length), 0, file);
          setPhotos(slug, restored);
          // The server never lost it. Only if the order was changed in the meantime
          // does it need telling where the photo now sits.
          if (!sameList(restored, before)) queuePhotos(slug, restored, 0);
        },
      },
    });
    removals.current.set(key, { slug, file, timer, undoToast });
  };

  /**
   * Upload photos.
   *
   * Each file shows as a faded tile the moment it is chosen, using a local
   * preview, so there is never a stretch where nothing appears to be happening.
   * Uploads run independently, so more can be added while others are still
   * going, and one failing does not take the others with it.
   */
  /**
   * Send one photo. Retries once, because a single dropped connection should
   * not need a person to notice and redo it, but a refusal (too large, wrong
   * type, not logged in) is reported immediately rather than retried.
   *
   * Returns the name it was saved under, or the reason it failed.
   */
  const sendOne = async (entry: PendingPhoto): Promise<{ saved: string } | { failed: string }> => {
    const failed = (reason: string) => ({ failed: reason });
    let ready: File;
    try {
      ready = await shrinkForUpload(entry.file);
    } catch (e) {
      if (e instanceof UnreadableImage && isHeic(entry.file)) {
        return failed(`${entry.file.name} is a HEIC photo this browser cannot open. On the iPhone, Settings › Camera › Formats › Most Compatible, or export it as a JPEG.`);
      }
      return failed(`${entry.file.name} could not be read.`);
    }
    if (ready.size > MAX_UPLOAD_BYTES) {
      return failed(`${entry.file.name} is still ${(ready.size / 1024 / 1024).toFixed(1)}MB after shrinking. Export it as a JPEG and try again.`);
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 800));
      const fd = new FormData();
      fd.append("slug", entry.slug);
      fd.append("files", ready);
      try {
        const res = await fetch("/api/admin/website", { method: "POST", body: fd });
        if (res.status === 401) {
          window.location.replace("/admin?next=/admin/website");
          return failed("Signed out.");
        }
        const data = await res.json().catch(() => ({}));
        if (res.ok) return { saved: Array.isArray(data.added) && data.added[0] ? String(data.added[0]) : "" };
        // the server's own words only when they read as a sentence, never a raw storage error
        const said = typeof data.error === "string" && !looksTechnical(data.error) ? data.error : "";
        // anything below 500 is a refusal: trying again would only repeat it
        if (res.status < 500) return failed(said || `${entry.file.name} was refused.`);
        if (attempt) return failed(said || `${entry.file.name} did not upload. Try again in a moment.`);
      } catch {
        if (attempt) return failed(`${entry.file.name} did not upload. Check your connection.`);
      }
    }
    return failed(`${entry.file.name} did not upload.`);
  };

  /** Run a batch of already-queued tiles, one at a time. */
  const runBatch = async (entries: PendingPhoto[]) => {
    const failures: string[] = [];
    let saved = 0;
    for (const entry of entries) {
      const result = await sendOne(entry);
      if ("failed" in result) {
        failures.push(result.failed);
        setPendingPhotos((p) => p.map((x) => (x.id === entry.id ? { ...x, failed: true } : x)));
      } else {
        saved++;
        if (result.saved) uploadedHere.current.add(`${entry.slug}/${result.saved}`);
        // The faded tile stays until a reload brings the photo itself, so it
        // never vanishes in between (a reload can be held back by another save).
        const seq = loadSeq.current;
        setPendingPhotos((p) =>
          p.map((x) => (x.id === entry.id ? { ...x, savedAs: result.saved || x.id, savedSeq: seq } : x))
        );
      }
    }
    if (failures.length) {
      // one specific reason is more useful than a count; several means the
      // count matters more, and each faded tile can be tried again
      const slug = entries[0].slug;
      const note =
        failures.length === 1
          ? failures[0]
          : `${failures.length} photos didn't upload. Select a faded one to retry.`;
      setUploadNotes((n) => ({ ...n, [slug]: note }));
      toast(
        failures.length === 1
          ? `A photo for ${nameOf(slug)} didn't upload.`
          : `${failures.length} photos for ${nameOf(slug)} didn't upload.`,
        { tone: "error" }
      );
      flashRow(slug);
    }
    // Reload once for the whole batch, not once per photo. It goes after any
    // save in progress and is never skipped, so the new photos always appear.
    if (saved) {
      setDirtyLocal(true);
      reloadWhenIdle(true);
    }
  };

  const enqueue = (entries: PendingPhoto[]) => {
    queue.current = queue.current.then(() => runBatch(entries)).catch(() => {});
  };

  /**
   * Add photos to a model.
   *
   * Every file shows immediately as a faded tile, so nothing is ever silently
   * in limbo, and more can be added while these are still going.
   */
  const upload = (slug: string, files: FileList | File[] | null) => {
    const all = Array.from(files || []);
    // HEIC often arrives with an empty type, so judge by name as well or real
    // iPhone photos get discarded here as "not an image"
    const list = all.filter(
      (f) => f.type.startsWith("image/") || isHeic(f) || /\.(jpe?g|png|webp|avif|gif)$/i.test(f.name)
    );
    const rejected = all.length - list.length;
    if (rejected > 0) {
      toast(`${rejected} file${rejected === 1 ? "" : "s"} skipped: only images can be added.`, { tone: "error" });
    }
    if (!list.length) return;

    const entries: PendingPhoto[] = list.map((file, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
      slug,
      file,
      preview: URL.createObjectURL(file),
    }));
    setPendingPhotos((p) => [...p, ...entries]);
    enqueue(entries);
  };

  /** Try a failed tile again, using the file that is still held in memory. */
  const retryPending = (id: string) => {
    const entry = pendingPhotos.find((x) => x.id === id);
    if (!entry) return;
    clearUploadNote(entry.slug);
    setPendingPhotos((p) => p.map((x) => (x.id === id ? { ...x, failed: false } : x)));
    enqueue([entry]);
  };

  /**
   * A faded tile's button is about to go (Retry, Discard): carry on from the same button on
   * the next photo that didn't upload, or the one before, else the + tile, not the top of the page.
   */
  const focusPast = (button: HTMLElement, label: "Try" | "Discard") => {
    const active = document.activeElement;
    if (active && active !== document.body && active !== button) return;
    const box = button.closest("[data-pending]")?.parentElement;
    if (!box) return;
    const same = [...box.querySelectorAll<HTMLElement>(`[data-pending] button[aria-label^="${label} "]`)];
    const i = same.indexOf(button);
    const to = same[i + 1] ?? same[i - 1] ?? box.querySelector<HTMLElement>('input[type="file"]');
    to?.focus({ preventScroll: true });
  };

  /** Give up on a failed tile. */
  const discardPending = (id: string) => {
    const gone = pendingPhotos.find((x) => x.id === id);
    // the last failed one gone: its note has nothing left to explain
    if (gone && !pendingPhotos.some((x) => x.id !== id && x.slug === gone.slug && x.failed)) clearUploadNote(gone.slug);
    setPendingPhotos((p) => {
      const g = p.find((x) => x.id === id);
      if (g) URL.revokeObjectURL(g.preview);
      return p.filter((x) => x.id !== id);
    });
  };

  const clearUploadNote = (slug: string) =>
    setUploadNotes((n) => {
      if (!(slug in n)) return n;
      const next = { ...n };
      delete next[slug];
      return next;
    });

  /**
   * Watch a build through to the end.
   *
   * The build records the board version it published, so the site is known to
   * be up to date the moment that number reaches the one we asked for. The job
   * is kept in this browser, so leaving the page and coming back carries on
   * watching instead of forgetting a publish was asked for.
   */
  const watchPublish = (job: PublishJob) => {
    writeJSON(PUBLISH_KEY, job);
    setPublishNoteHidden(!!job.hidden);
    // Without a GitHub token nothing starts the build: it waits for GitHub's
    // scheduled check, which is set to every 5 minutes but measured at 29 to 53
    // minutes apart. So a long wait here is normal and must not be reported as
    // a fault. With a token the build starts at once and only needs minutes.
    const limit = (job.started ? 20 : 75) * 60000;
    setPub({
      phase: job.started ? "building" : "queued",
      at: job.since,
      message: job.started
        ? "The build takes about four minutes. You can leave this page."
        : "GitHub usually starts the build within the hour, then it takes a few minutes.",
    });
    if (poll.current) window.clearInterval(poll.current);
    const stop = () => {
      if (poll.current) window.clearInterval(poll.current);
      poll.current = null;
    };
    const check = async () => {
      let status: { published: number | null } | null = null;
      try {
        const res = await fetch("/api/admin/website/publish", { cache: "no-store" });
        if (res.status === 401) return window.location.replace("/admin?next=/admin/website");
        if (res.ok) status = await res.json();
      } catch {
        return; // a blip mid-build is not a failure; keep waiting
      }
      if (status && typeof status.published === "number" && status.published >= job.target) {
        stop();
        writeJSON(PUBLISH_KEY, null);
        if (status.published === job.target && job.fp) writeJSON(PUBLISHED_FP_KEY, { version: job.target, fp: job.fp });
        setPub({ phase: "done", at: Date.now(), message: "Published. The site is up to date." });
        tellPhone("Published. The site is up to date.");
        setDirtyLocal(false);
        const published = status.published;
        setManifest((m) => (m ? { ...m, published_version: published } : m));
        reloadWhenIdle();
        return;
      }
      if (Date.now() - job.since >= limit) {
        stop();
        if (job.started) {
          writeJSON(PUBLISH_KEY, null);
          setPub({
            phase: "error",
            at: job.since,
            message: "The build hasn't finished after 20 minutes, so something may be wrong with it. Try publishing again.",
          });
          tellPhone("The build hasn't finished.", true);
        } else {
          // still not a fault: it publishes on its own once GitHub runs
          setPub({ phase: "slow", at: job.since, message: "Still waiting on GitHub. It will publish on its own, so check back later." });
        }
      }
    };
    void check();
    poll.current = window.setInterval(check, 10000);
  };

  /** True when the publish note's spot, at the top of the page on a phone, is scrolled out of sight. */
  const publishNoteOutOfSight = () => {
    const spot = publishNoteSpot.current;
    if (!spot) return false;
    const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
    return spot.getBoundingClientRect().top < header;
  };

  /** Bring the publish note into view (on a phone it sits at the top of the page). */
  const showPublishNote = () => {
    setPublishNoteHidden(false);
    const job = readJSON<PublishJob>(PUBLISH_KEY);
    if (job?.hidden) writeJSON(PUBLISH_KEY, { ...job, hidden: false });
    if (window.matchMedia(PHONE).matches) {
      window.setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
    }
  };

  const hidePublishNote = () => {
    setPublishNoteHidden(true);
    const job = readJSON<PublishJob>(PUBLISH_KEY);
    if (job) writeJSON(PUBLISH_KEY, { ...job, hidden: true });
  };

  /**
   * On a phone, scrolled down the board, the note at the top can't be seen,
   * so the outcome also shows as a toast. The header still says where it's up to.
   */
  const tellPhone = (text: string, failed = false) => {
    if (!window.matchMedia(PHONE).matches || !publishNoteOutOfSight()) return;
    toast(text, failed ? { tone: "error", action: { label: "See why", onClick: showPublishNote } } : undefined);
  };

  const publish = async () => {
    setShowPublishDetail(false);
    setPublishNoteHidden(false);
    setPub({ phase: "starting" });
    // Anything still waiting to save goes first, so the build has it.
    window.clearTimeout(boardTimer.current);
    void flushBoard();
    for (const slug of [...photoDrafts.current.keys()]) void flushPhotos(slug);
    for (const key of [...removals.current.keys()]) commitRemoval(key);
    await writeChain.current;
    const fp = latestManifest.current ? publicFingerprint(latestManifest.current) : undefined;
    let res: Response;
    try {
      res = await fetch("/api/admin/website/publish", { method: "POST" });
    } catch {
      setPub({ phase: "error", message: "Couldn't reach the server. Check your connection and try again." });
      tellPhone("Couldn't publish.", true);
      return;
    }
    if (res.status === 401) {
      window.location.replace("/admin?next=/admin/website");
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const plain = typeof data.error === "string" && !looksTechnical(data.error) ? data.error : "";
      const raw = data.detail || (plain ? "" : data.error) || "";
      setPub({
        phase: "error",
        at: nowMs(),
        message: plain || "Couldn't start the build. The board is saved, so try again in a moment.",
        detail: raw ? `${raw} (${res.status})` : `The server answered ${res.status}.`,
      });
      tellPhone("Couldn't publish.", true);
      return;
    }
    if (data.upToDate) {
      setPub({ phase: "done", at: nowMs(), message: "Everything on the board is already on the site." });
      tellPhone("Everything on the board is already on the site.");
      setDirtyLocal(false);
      return;
    }
    watchPublish({ target: data.version, started: Boolean(data.started), since: nowMs(), fp });
    tellPhone(data.started ? "Building the site. It takes about four minutes." : "Queued. GitHub usually starts the build within the hour.");
  };

  // A publish asked for earlier (or in another tab) is still being waited on: carry on watching it.
  const watchRef = useRef(watchPublish);
  useEffect(() => {
    watchRef.current = watchPublish;
  });
  const resumed = useRef(false);
  useEffect(() => {
    if (!manifest || resumed.current) return;
    const job = readJSON<PublishJob>(PUBLISH_KEY);
    if (!job || typeof job.target !== "number") {
      resumed.current = true;
      return;
    }
    if ((manifest.published_version ?? -1) >= job.target) {
      resumed.current = true;
      writeJSON(PUBLISH_KEY, null);
      if (manifest.published_version === job.target && job.fp) writeJSON(PUBLISHED_FP_KEY, { version: job.target, fp: job.fp });
      return;
    }
    const t = window.setTimeout(() => {
      resumed.current = true;
      watchRef.current(job);
    }, 0);
    return () => window.clearTimeout(t);
  }, [manifest]);

  // "Published" stays long enough to be seen, then the header goes back to one row.
  useEffect(() => {
    if (pub.phase !== "done") return;
    const t = window.setTimeout(() => setPub((p) => (p.phase === "done" ? { phase: "idle" } : p)), 30000);
    return () => window.clearTimeout(t);
  }, [pub.phase]);

  // never leave a build being watched, or an upload half sent, behind a closed tab
  useEffect(() => {
    return () => {
      if (poll.current) window.clearInterval(poll.current);
    };
  }, []);

  // Leaving the page: send any reorder still waiting (and any on its way, in
  // case the closing page cuts it off) with keepalive, so a quick close or
  // reload doesn't lose it. Ask first only for other saves still on their way.
  // Removed photos are only deleted once the page is really going (pagehide or
  // unmount): after "Leave site?" and Stay, their Undo still works.
  useEffect(() => {
    const sendNow = (body: Record<string, unknown>) =>
      fetch("/api/admin/website", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
      }).catch(() => {});
    const drafts = boardDraft;
    const photos = photoDrafts;
    const removed = removals;
    const sendingBoard = boardSending;
    const sendingPhotos = photosSending;
    const inFlight = writesInFlight;
    // beforeunload and then pagehide both flush: don't send the same thing twice
    const recent = new Map<string, number>();
    const sendOnce = (body: Record<string, unknown>) => {
      const key = JSON.stringify(body);
      if (Date.now() - (recent.get(key) ?? 0) < 5000) return;
      recent.set(key, Date.now());
      sendNow(body);
    };
    const flushNow = (withRemovals = true) => {
      // beforeunload and then pagehide on the same way out add to one note
      let sent: Flushed = { at: Date.now() };
      try {
        const f = JSON.parse(sessionStorage.getItem(FLUSHED_KEY) || "null") as Flushed | null;
        if (f && typeof f.at === "number" && Date.now() - f.at < 5000) sent = f;
      } catch {}
      // The same order saved twice changes nothing, so one already on its way is sent again too.
      const board = drafts.current ?? sendingBoard.current;
      if (board) {
        sendOnce({ board });
        sent.board = board;
      }
      drafts.current = null;
      window.clearTimeout(boardTimer.current);
      for (const [slug, list] of new Map([...sendingPhotos.current, ...photos.current])) {
        sendOnce({ slug, photos: list });
        (sent.photos ??= {})[slug] = list;
        window.clearTimeout(photoTimers.current.get(slug));
      }
      photos.current.clear();
      // Removed photos whose Undo hasn't run out are gone as far as the person
      // is concerned, so delete them now rather than leave them on the site.
      for (const { slug, file, timer, undoToast } of withRemovals ? removed.current.values() : []) {
        window.clearTimeout(timer);
        // its Undo can't bring the photo back now, so it mustn't follow onto the next page
        toast.dismiss(undoToast);
        fetch(`/api/admin/website?slug=${encodeURIComponent(slug)}&file=${encodeURIComponent(file)}`, {
          method: "DELETE",
          keepalive: true,
        }).catch(() => {});
        (sent.removed ??= []).push(`${slug}/${file}`);
      }
      if (withRemovals) removed.current.clear();
      // so the next page (a reload, or coming back) shows these until they land
      if (sent.board || sent.photos || sent.removed) {
        try {
          sessionStorage.setItem(FLUSHED_KEY, JSON.stringify(sent));
        } catch {}
      }
    };
    const beforeUnload = (e: BeforeUnloadEvent) => {
      // orders are taken care of by the flush; anything else on its way is worth a warning
      const others = inFlight.current - (sendingBoard.current ? 1 : 0) - sendingPhotos.current.size;
      if (others > 0) e.preventDefault();
      // The admin tabs ask "would leaving lose anything?" with a made-up event, and may
      // not leave at all (the tab you're on, or Stay). Answer only: send and delete nothing.
      if (!e.isTrusted) return;
      // The browser may still ask "Leave site?", so removed photos wait for pagehide.
      flushNow(false);
    };
    const pageHide = () => flushNow();
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("pagehide", pageHide);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("pagehide", pageHide);
      flushNow();   // leaving the page inside the app (the logo link) unmounts without a pagehide
    };
  }, [toast]); // toast never changes, so this still runs once

  useEffect(() => {
    try {
      if (Object.keys(drafts).length) sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      else sessionStorage.removeItem(DRAFTS_KEY);
    } catch {
      /* private mode: they just don't outlive the page */
    }
  }, [drafts]);

  // Details typed but not saved: ask before leaving.
  useEffect(() => {
    if (!manifest || !Object.keys(drafts).some((slug) => isDraftChanged(drafts[slug], manifest.models[slug]))) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    // A link to another admin page (the header) asks here, the same question as closing
    // them, instead of the browser's "Leave site?" and a full page load.
    const onLink = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      const changed = unsavedAmong(Object.keys(latestDrafts.current));
      if (!changed.length) return;
      e.preventDefault();
      e.stopPropagation();
      void discardEditsRef.current(changed).then(async (ok) => {
        if (!ok) return;
        // Once the page has caught up, nothing's left unsaved and the link goes on as usual.
        for (let i = 0; i < 20 && unsavedAmong(changed).length; i++) await new Promise((r) => setTimeout(r, 50));
        if (a.isConnected) a.click();
      });
    };
    window.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("click", onLink, true);
    };
  }, [drafts, manifest]);

  useEffect(() => {
    const pending = pendingPhotos.filter((x) => !x.failed && !x.savedAs).length;
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pendingPhotos]);


  if (!manifest) {
    return (
      <div className="min-h-screen bg-white text-nice-black">
        <AdminHeader
          current="/admin/website"
          actions={
            <button type="button" className="btn btn-secondary btn-sm" disabled>
              Publish
            </button>
          }
        />
        <main id="main" className="mx-auto max-w-5xl px-5 sm:px-6 py-8">
          <h1 className="text-2xl font-semibold">Website</h1>
          {loadError ? (
            <div role="alert" className="mt-10 flex flex-col items-center gap-3 px-6 py-12 text-center">
              <p className="text-sm text-neutral-600">{loadError.message}</p>
              {loadError.detail && (
                <details className="max-w-md text-[12px] text-neutral-500">
                  <summary className="inline rounded-md px-1 underline underline-offset-2 hover:text-nice-black">
                    Details
                  </summary>
                  <p className="mt-1.5 break-words">{loadError.detail}</p>
                </details>
              )}
              <button
                type="button"
                onClick={() => {
                  setLoadError(null);
                  load();
                }}
                className="btn btn-secondary btn-sm"
              >
                Try again
              </button>
            </div>
          ) : (
            <div aria-busy="true" aria-label="Loading the board">
              <Skeleton className="mt-2.5 h-4 w-56" />
              <div className="mt-7 mb-5 flex h-10 items-end gap-5 border-b border-neutral-100 pb-2.5">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-4 w-20" />
              </div>
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="flex h-[45px] items-center gap-3 border-b border-neutral-100">
                  <span className="w-12 shrink-0" />
                  <Skeleton className="h-8 w-6 shrink-0 rounded-[3px]" />
                  <Skeleton className="h-3.5" style={{ width: `${110 + ((i * 37) % 70)}px` }} />
                  <span className="flex-1" />
                  <Skeleton className="hidden h-3 w-20 sm:block" />
                  <Skeleton className="hidden h-3 w-16 sm:block" />
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    );
  }

  // a reload must not lose the fact that the live site is behind
  const behind = dirtyLocal || manifest.version !== (manifest.published_version ?? -1);
  const publishedFp = readJSON<{ version: number; fp: string }>(PUBLISHED_FP_KEY);
  // Only things the site shows count: a changed date or a Pending person alone is nothing to publish.
  const dirty =
    behind &&
    !(publishedFp && publishedFp.version === manifest.published_version && publishedFp.fp === publicFingerprint(manifest));
  const publishing = pub.phase === "starting" || pub.phase === "building" || pub.phase === "queued";
  const totalPhotos = manifest.board.reduce((n, s) => n + (manifest.models[s]?.photos.length || 0), 0);

  const isOverdue = (m?: Model) => !!m && (needsTestShoot(m) || goneQuiet(m));
  /**
   * The two dates, shown on the row and editable from it. Opening someone just
   * to say "spoke to them" was too much friction, and friction is what stops
   * this kind of tracking being kept up. Both are always there, so a first test
   * shoot can be logged from the normal board.
   */
  const dateCell = (slug: string, m: Model, field: DateField) => {
    const spoke = field === "last_check_in";
    const d = m[field];
    const warn = spoke ? goneQuiet(m) : needsTestShoot(m);
    const text = spoke
      ? d ? `spoke ${withAgo(d)}` : "not contacted yet"
      : d ? `shot ${withAgo(d)}` : "not shot yet";
    const title = spoke
      ? warn
        ? `Over ${CHECK_IN_DAYS} days since we last spoke (${longDate(d)})`
        : d
        ? `Last spoke ${longDate(d)}`
        : undefined
      : !d
      ? undefined
      : warn
      ? `Over 6 months since their last test shoot (${longDate(d)})`
      : `Last test shoot ${longDate(d)}`;
    return (
      <DateMenu
        key={field}
        label={text}
        value={d}
        title={title}
        question={spoke ? "When did we last speak?" : "When did they last shoot?"}
        ariaLabel={`${m.full_name || slug}: ${text}. Change ${spoke ? "when we last spoke" : "their last test shoot"}`}
        onPick={(v) => setDate(slug, field, v)}
        className={warn ? "text-amber-700" : "text-neutral-500"}
      />
    );
  };

  /** "7 photos", "no photos" (amber), or "adding 3…" while uploads run. */
  const photoCount = (slug: string, m: Model) => {
    const adding = pendingPhotos.filter((u) => u.slug === slug && !u.failed).length;
    if (adding) return { text: `adding ${adding}…`, tone: "text-neutral-700" };
    if (m.photos.length === 0) return { text: "no photos", tone: "text-amber-700" };
    return { text: plural(m.photos.length, "photo"), tone: "text-neutral-500" };
  };

  const startEditing = (slug: string, m: Model) => {
    const measurements: Measurements = {};
    for (const f of MEASUREMENT_FIELDS) {
      const v = m.measurements?.[f.key];
      // "177cm" is edited as 177 next to a fixed "cm"
      if (v) measurements[f.key] = f.cm ? stripCm(v) : v;
    }
    setDrafts((d) => ({ ...d, [slug]: { full_name: m.full_name || "", measurements } }));
  };

  const stopEditing = (slug: string) =>
    setDrafts((d) => {
      const next = { ...d };
      delete next[slug];
      return next;
    });

  const draftChanged = (slug: string) => isDraftChanged(drafts[slug], manifest.models[slug]);

  const saveDetails = async (slug: string) => {
    const d = drafts[slug];
    const m = manifest.models[slug];
    if (!d || !m) return;
    const measurements: Measurements = {};
    for (const f of MEASUREMENT_FIELDS) {
      // A detail that wasn't touched is saved exactly as it was stored.
      if (!fieldChanged(f, d, m)) {
        measurements[f.key] = m.measurements?.[f.key] || "";
        continue;
      }
      const v = (d.measurements[f.key] || "").trim();
      // one that was changed in a cm field is saved as "177cm", the same as details brought across from a signing
      measurements[f.key] = f.cm ? withCm(v) : v;
    }
    setSavingDetails(slug);
    const r = await save(
      { slug, full_name: d.full_name.trim(), measurements },
      { failed: `Couldn't save ${nameOf(slug)}'s details.`, slug }
    );
    setSavingDetails(null);
    if (r.ok) {
      stopEditing(slug);
      focusEdit(slug);
      flashRow(slug, "note");
      reloadWhenIdle(true);
    }
  };

  const waiting = manifest.waiting || [];
  const source = tab === "live" ? manifest.board : waiting;
  const q = query.trim().toLowerCase();
  // Ordering only means something against the whole live board.
  const reorderable = tab === "live" && !onlyOverdue && !q;
  const overdueHere = source.filter((s) => isOverdue(manifest.models[s]));
  const matches = (slug: string) =>
    !q || slug.includes(q) || (manifest.models[slug]?.full_name || "").toLowerCase().includes(q);
  // longest without a shoot first, so you start at the top and work down
  const shown = (
    onlyOverdue
      ? [...overdueHere].sort(
          (a, b) =>
            (daysSince(manifest.models[b].last_test_shoot) ?? 99999) -
            (daysSince(manifest.models[a].last_test_shoot) ?? 99999)
        )
      : source
  ).filter(matches);
  const tabName = tab === "live" ? "Live" : "Pending";
  // Signings hidden with ×, so one hidden by mistake can be offered again.
  const hiddenSignings = manifest.dismissed || [];
  const hiddenMenu = (label: string) => (
    <Menu
      label="Hidden signings"
      trigger={(props) => (
        <>
          <button {...props} className="btn btn-ghost btn-sm shrink-0 text-neutral-600">
            {label} <span className="tabular-nums">{hiddenSignings.length}</span>
          </button>
        </>
      )}
      items={hiddenSignings.map((name) => ({
        label: `Show ${name} again`,
        onSelect: () => void showSigning(name),
      }))}
    />
  );

  const waitingOnBuild = pub.phase === "queued" || pub.phase === "building";
  /** What a publish is up to, in words, beside the Publish button. */
  const publishLabel = publishing ? (
    pub.phase === "starting" ? (
      <span className="text-neutral-600">Publishing</span>
    ) : (
      // Queued or building: the note under it can be put away and brought back from here
      <button
        type="button"
        onClick={() => (publishNoteHidden || isPhone ? showPublishNote() : hidePublishNote())}
        aria-expanded={!publishNoteHidden}
        aria-controls="publish-note"
        title={publishNoteHidden ? "Show what's happening" : undefined}
        className="relative -mx-1.5 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-neutral-600 hover:bg-neutral-100 hover:text-nice-black max-sm:before:absolute max-sm:before:-inset-y-1 max-sm:before:inset-x-0"
      >
        <Spinner />
        {pub.phase === "queued" ? "Queued" : "Building"}
        {pub.at && <span className="tabular-nums">since {clock(pub.at)}</span>}
      </button>
    )
  ) : pub.phase === "error" ? (
    isPhone ? (
      <button
        type="button"
        onClick={showPublishNote}
        className="relative -mx-1.5 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-red-600 hover:bg-neutral-100 before:absolute before:-inset-y-1 before:inset-x-0"
      >
        <span aria-hidden className="size-1.5 rounded-full bg-red-500" />
        Publish failed
      </button>
    ) : (
      <>
        <span aria-hidden className="size-1.5 rounded-full bg-red-500" />
        <span className="text-red-600">Publish failed</span>
      </>
    )
  ) : dirty ? (
    <>
      <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />
      <span className="text-amber-700">Unpublished changes</span>
    </>
  ) : (
    <span className="text-neutral-500">Site up to date</span>
  );

  const showNote = pub.phase !== "idle" && pub.phase !== "starting" && !(waitingOnBuild && publishNoteHidden);
  /** The longer note: what's happening, what went wrong, and what to do next. */
  const publishNote = showNote ? (
    <div id="publish-note" className="text-[13px]">
      {/* queued or building there's only the ×, so it stays beside the sentence even on the narrowest phones */}
      <div className={`flex items-center gap-x-3 gap-y-1.5 ${waitingOnBuild ? "" : "flex-wrap"}`}>
        <p
          className={`min-w-0 flex-1 basis-60 ${
            pub.phase === "error" ? "text-red-600" : pub.phase === "done" ? "text-nice-black" : "text-neutral-600"
          }`}
        >
          {pub.message}
          {pub.at && (pub.phase === "done" || pub.phase === "error" || pub.phase === "slow") && (
            <span className="text-neutral-500">
              {" "}
              {pub.phase === "slow" ? `Since ${clock(pub.at)}.` : `${clock(pub.at)}.`}
            </span>
          )}
        </p>
        {/* on a phone these drop below the sentence: line a borderless first button up with it */}
        <div className={`-my-1 flex items-center gap-1 ${pub.detail || pub.phase === "done" ? "max-sm:-ml-3" : ""}`}>
          {pub.detail && (
            <button
              type="button"
              aria-expanded={showPublishDetail}
              onClick={() => setShowPublishDetail((v) => !v)}
              className="btn btn-ghost btn-sm"
            >
              Details
            </button>
          )}
          {(pub.phase === "error" || pub.phase === "slow") && (
            <button type="button" onClick={publish} className="btn btn-secondary btn-sm">
              Try again
            </button>
          )}
          {pub.phase === "done" && (
            <a href="https://nicepeople.au" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
              View the site <ExternalIcon />
            </a>
          )}
          <IconButton
            aria-label={waitingOnBuild ? "Hide this note" : "Dismiss"}
            title={waitingOnBuild ? "Hide" : undefined}
            onClick={() => {
              if (waitingOnBuild) return hidePublishNote();
              setPub({ phase: "idle" });
              if (pub.phase === "slow") writeJSON(PUBLISH_KEY, null);
            }}
          >
            <CrossIcon className="size-4" />
          </IconButton>
        </div>
      </div>
      {showPublishDetail && pub.detail && (
        <pre className="mt-2 max-h-20 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-nice-border bg-white p-3 font-mono text-xs text-neutral-600 sm:max-h-40 sm:border-0 sm:bg-neutral-50">
          {pub.detail}
        </pre>
      )}
    </div>
  ) : null;

  return (
    <div className="min-h-screen bg-white text-nice-black">
      <AdminHeader
        current="/admin/website"
        actions={
          <>
            <span className="flex items-center gap-1.5 whitespace-nowrap text-[13px]">{publishLabel}</span>
            <button
              type="button"
              onClick={publish}
              disabled={pub.phase === "starting"}
              className={`btn btn-sm ${dirty && !publishing ? "btn-primary" : "btn-secondary"}`}
            >
              {pub.phase === "starting" && <Spinner />}
              Publish
            </button>
          </>
        }
        subheader={!isPhone && publishNote ? publishNote : undefined}
      />

      {/* Said aloud as it changes, wherever the note itself is showing */}
      <p className="sr-only" role="status" aria-live="polite">
        {pub.phase !== "idle" && pub.phase !== "error" ? pub.message : ""}
      </p>
      <p className="sr-only" role="alert">
        {pub.phase === "error" ? pub.message : ""}
      </p>

      {/* room at the bottom so a message never sits over the last rows */}
      <main ref={mainRef} id="main" className="mx-auto max-w-5xl px-5 sm:px-6 pt-8 pb-24">
        <div ref={publishNoteSpot} />
        {isPhone && publishNote && (
          <div className="-mt-3 mb-5 rounded-lg border border-nice-border bg-neutral-50 px-3 py-2.5">{publishNote}</div>
        )}
        <div className="mb-4">
          <h1 className="text-2xl font-semibold">Website</h1>
          <p className="mt-1 text-[13px] text-neutral-500">
            {manifest.board.length} live · {waiting.length} pending · {plural(totalPhotos, "photo")} on the site
          </p>
        </div>

        {/* tabs read as quiet text, underlined when active. They stay at the top as you
            scroll, so the other tab (and a search to clear) is never a long way back up. */}
        <div
          ref={tabsRef}
          data-sticky-bar=""
          style={{ top: "var(--np-top, 0px)" }}
          className="sticky z-20 mb-4 flex items-center gap-5 border-b border-nice-border bg-white pt-2 shadow-[-6px_0_white,6px_0_white]"
        >
          <div role="tablist" aria-label="Board" className="flex shrink-0 items-center gap-5">
            {([
              ["live", "Live", manifest.board.length],
              ["waiting", "Pending", waiting.length],
            ] as const).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-selected={tab === key}
                aria-controls="board-panel"
                tabIndex={tab === key ? 0 : -1}
                onClick={() => {
                  if (tab !== key) setView({ tab: key }, { push: true });
                }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  const next = key === "live" ? "waiting" : "live";
                  setView({ tab: next }, { push: true });
                  document.getElementById(`tab-${next}`)?.focus();
                }}
                className={`relative -mb-px border-b-2 pb-2.5 text-sm whitespace-nowrap transition-colors max-sm:before:absolute max-sm:before:-inset-x-2 max-sm:before:-top-2 max-sm:before:bottom-0 ${
                  tab === key
                    ? "border-nice-black font-medium text-nice-black"
                    : "border-transparent text-neutral-500 hover:text-nice-black"
                }`}
              >
                {label} <span className="tabular-nums text-neutral-500">{count}</span>
              </button>
            ))}
          </div>
          {searchAway && (query.trim() || onlyOverdue) && (
            <button
              type="button"
              onClick={() => showEveryone({ q: "", attention: false })}
              title="Show everyone"
              aria-label={`Show everyone, not just ${[query.trim() && `“${query.trim()}”`, onlyOverdue && "who needs attention"].filter(Boolean).join(" and ")}`}
              className="mb-1.5 ml-auto flex h-6 min-w-0 items-center gap-1 rounded-full border border-nice-border pr-1.5 pl-2.5 text-[12px] text-nice-black hover:bg-neutral-50"
            >
              <span className="truncate">
                {query.trim() && `“${query.trim()}”`}
                {query.trim() && onlyOverdue && " · "}
                {onlyOverdue && <span className="text-amber-700">needs attention</span>}
              </span>
              <CrossIcon className="size-3 shrink-0 text-neutral-500" />
            </button>
          )}
        </div>

        <div ref={searchRowRef} className="mb-4 flex flex-wrap items-center gap-2">
          {/* never narrower than "Find a person" (plus the space the browser keeps for its clear button):
              on small phones, under about 370px, the chip goes under it instead */}
          <div className="relative isolate min-w-42 flex-1 sm:max-w-64">
            {/* a taller target on phones without a taller box: taps just above or below still find the field */}
            <label htmlFor="board-search" aria-hidden className="absolute inset-x-0 -inset-y-1 -z-10 sm:hidden" />
            <input
              id="board-search"
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => (e.target.value || !query ? setView({ q: e.target.value }) : showEveryone({ q: "" }))}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  showEveryone({ q: "" });
                }
              }}
              placeholder="Find a person"
              aria-label={`Find a person in ${tabName}`}
              autoComplete="off"
              enterKeyHint="search"
              className="field field-sm pr-8"
            />
            {!query && (
              <kbd
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-2.5 my-auto grid h-5 place-items-center rounded border border-nice-border px-1.5 text-[11px] text-neutral-500 pointer-coarse:hidden"
              >
                /
              </kbd>
            )}
          </div>
          {(overdueHere.length > 0 || onlyOverdue) && (
            <button
              type="button"
              aria-pressed={onlyOverdue}
              onClick={() => (onlyOverdue ? showEveryone({ attention: false }) : setView({ attention: true }))}
              title={`Not spoken to in ${CHECK_IN_DAYS} days, or no test shoot in 6 months`}
              className={`btn btn-sm ${
                onlyOverdue
                  ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  : "btn-secondary"
              }`}
            >
              <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />
              Needs attention <span className="tabular-nums">{overdueHere.length}</span>
            </button>
          )}
        </div>

        {newSignings.length > 0 && (
          <section aria-labelledby="signings-title" className="mb-5 rounded-lg border border-nice-border bg-neutral-50 px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 id="signings-title" className="text-[13px] font-medium text-nice-black">
                  {newSignings.length} signed {newSignings.length === 1 ? "agreement isn't" : "agreements aren't"} set up
                  here yet
                </h2>
                <p className="mt-0.5 text-[12px] text-neutral-500">
                  Adding someone brings their photos and measurements across, into Pending.
                </p>
              </div>
              {hiddenSignings.length > 0 && hiddenMenu("Hidden")}
            </div>
            <ul className="mt-2 divide-y divide-nice-border">
              {newSignings.map((n) => (
                <li key={n.id} className="flex items-center gap-2 py-2 first:pt-1 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-nice-black">{n.name}</p>
                    <p className="text-[12px] text-neutral-500">
                      {busy.has(n.id)
                        ? n.photos > 0
                          ? `Bringing ${plural(n.photos, "photo")} across…`
                          : "Adding…"
                        : `Signed ${longDate(n.signed_on)} · ${n.photos > 0 ? plural(n.photos, "photo") : "no photos"}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void addPerson(n)}
                    disabled={busy.has(n.id)}
                    className="btn btn-secondary btn-sm shrink-0"
                  >
                    {busy.has(n.id) ? <Spinner /> : <PlusIcon className="size-3.5" />}
                    {busy.has(n.id) ? "Adding" : "Add"}
                    <span className="sr-only"> {n.name} to Pending</span>
                  </button>
                  <IconButton
                    aria-label={`Hide ${n.name}`}
                    title="Hide"
                    onClick={() => void dismissSigning(n)}
                    disabled={busy.has(n.id)}
                    className="shrink-0"
                  >
                    <CrossIcon className="size-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        )}

        {onlyOverdue ? (
          <p className="mb-2 text-[12px] text-neutral-500">
            Not spoken to in {CHECK_IN_DAYS} days, or no test shoot in 6 months.{" "}
            <button
              type="button"
              onClick={() => showEveryone({ attention: false })}
              className="relative rounded underline underline-offset-2 hover:text-nice-black max-sm:before:absolute max-sm:before:-inset-x-1 max-sm:before:-inset-y-3"
            >
              Show everyone
            </button>
          </p>
        ) : q ? (
          tab === "live" && <p className="mb-2 text-[12px] text-neutral-500">Reordering is off while you search.</p>
        ) : (
          tab === "live" &&
          manifest.board.length > 1 && (
            <p className="mb-2 text-[12px] text-neutral-500">The order people appear on nicepeople.au.</p>
          )
        )}

        {tab === "waiting" && !onlyOverdue && (
          <p className="text-[12px] text-neutral-500 mb-2">Not showing on the site.</p>
        )}

        {shown.length === 0 && (
          <div className="py-10 text-center text-[13px] text-neutral-500">
            {q ? (
              <>
                <p>No one in {tabName} matches “{query.trim()}”.</p>
                <button type="button" onClick={() => showEveryone({ q: "" })} className="btn btn-ghost btn-sm mt-2">
                  Clear search
                </button>
              </>
            ) : onlyOverdue ? (
              <p>Everyone in {tabName} is up to date.</p>
            ) : tab === "waiting" ? (
              <p>Nothing pending. Everyone signed is live.</p>
            ) : (
              <p>Nobody live yet.</p>
            )}
          </div>
        )}

        <div ref={rowListRef} id="board-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="relative">
          {dropLine && (
            <div
              aria-hidden
              style={{ top: dropLine.top - 1 }}
              className="pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-nice-black"
            />
          )}
          {shown.map((slug) => {
            const m = manifest.models[slug];
            if (!m) return null;
            const first = m.photos[0];
            const isOpen = open.has(slug);
            const boardIndex = manifest.board.indexOf(slug);
            const name = m.full_name || slug;
            const count = photoCount(slug, m);
            const draft = drafts[slug];
            const unsaved = !!draft && draftChanged(slug);
            return (
              <div
                key={slug}
                data-model={slug}
                className={`relative border-b border-neutral-100 last:border-0 transition-colors duration-500 ${
                  flash?.slug === slug
                    ? flash.tone === "error"
                      ? "bg-red-50/70 before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-red-500"
                      : "bg-neutral-100/80"
                    : ""
                }`}
              >
                <div
                  {...(reorderable ? rowProps(slug) : {})}
                  onKeyDown={(e) => {
                    // S: spoke today. T: test shoot today.
                    if (shouldIgnoreHotkey(e.nativeEvent) || e.shiftKey) return;
                    // keys typed in the date picker (it sits in a portal but still bubbles here)
                    if ((e.target as Element).closest('[role="dialog"]')) return;
                    const k = e.key.toLowerCase();
                    if (k !== "s" && k !== "t") return;
                    e.preventDefault();
                    stampToday(slug, k === "s" ? "last_check_in" : "last_test_shoot");
                  }}
                  onClick={(e) => {
                    // the dates, arrows and name are buttons of their own
                    if (justDragged()) return;
                    if ((e.target as Element).closest("button, a, input, select, label")) return;
                    toggleOpen(slug);
                  }}
                  // Open, their name stays at the top while you look through a long panel,
                  // so it can be closed (or you can see whose it is) from anywhere in it.
                  // Not on phones, where the name takes two lines: the panel ends with Close.
                  style={isOpen ? { top: "var(--np-sticky, 0px)" } : undefined}
                  className={`group/row flex items-center gap-2 sm:gap-3 py-2 sm:py-1.5 pr-1 rounded-lg hover:bg-neutral-50 cursor-pointer select-none transition-[background-color,opacity] ${
                    draggingRow === slug ? "opacity-40" : ""
                  } ${
                    isOpen
                      ? `sm:sticky sm:z-10 sm:shadow-[-6px_0_white,6px_0_white] ${
                          flash?.slug === slug ? (flash.tone === "error" ? "sm:bg-red-50" : "sm:bg-neutral-100") : "sm:bg-white"
                        }`
                      : ""
                  }`}
                >
                  {reorderable && (
                    <span className="relative flex shrink-0 items-center self-stretch">
                      {/* the grip is always there, faintly; drag it (or, with a mouse, the whole row) */}
                      <span
                        {...handleProps(slug)}
                        aria-hidden
                        title="Drag to move"
                        className="grid w-7 sm:w-5 self-stretch place-items-center cursor-grab text-neutral-300 group-hover/row:text-neutral-500 transition-colors"
                      >
                        <GripIcon />
                      </span>
                      {/* On touch screens the arrows are always there, beside the grip, with
                          40px targets on phones. With a mouse they wait in the margin to the
                          left and show on hover or focus, so rows don't start with a blank gap. */}
                      <span className="flex flex-col transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 group-focus-within/row:opacity-100 sm:pointer-fine:absolute sm:pointer-fine:inset-y-0 sm:pointer-fine:right-full sm:pointer-fine:justify-center">
                        <button
                          type="button"
                          id={`up-${slug}`}
                          onClick={(e) => arrowClick(slug, -1, e)}
                          disabled={boardIndex === 0}
                          aria-label={`Move ${name} up`}
                          className="relative grid h-8 w-8 place-items-center rounded text-neutral-500 hover:text-nice-black hover:bg-neutral-100 disabled:opacity-25 focus-visible:outline-offset-0 max-sm:before:absolute max-sm:before:-inset-x-1 max-sm:before:-top-2 max-sm:before:bottom-0 sm:h-6 sm:pointer-fine:h-4 sm:pointer-fine:w-6"
                        >
                          <ChevronIcon dir="up" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          id={`down-${slug}`}
                          onClick={(e) => arrowClick(slug, 1, e)}
                          disabled={boardIndex === manifest.board.length - 1}
                          aria-label={`Move ${name} down`}
                          className="relative grid h-8 w-8 place-items-center rounded text-neutral-500 hover:text-nice-black hover:bg-neutral-100 disabled:opacity-25 focus-visible:outline-offset-0 max-sm:before:absolute max-sm:before:-inset-x-1 max-sm:before:top-0 max-sm:before:-bottom-2 sm:h-6 sm:pointer-fine:h-4 sm:pointer-fine:w-6"
                        >
                          <ChevronIcon dir="down" className="size-3.5" />
                        </button>
                      </span>
                    </span>
                  )}

                  {first && urls[`models/${slug}/${first}`] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={urls[`models/${slug}/${first}`]}
                      alt=""
                      draggable={false}
                      // a long board fetches only the faces near the screen
                      loading="lazy"
                      decoding="async"
                      className="w-6 h-8 shrink-0 object-cover rounded-[3px] bg-neutral-100"
                    />
                  ) : (
                    <div className="w-6 h-8 shrink-0 rounded-[3px] bg-neutral-100" />
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={`panel-${slug}`}
                        onClick={() => toggleOpen(slug)}
                        onKeyDown={(e) => {
                          const upDown = e.key === "ArrowUp" || e.key === "ArrowDown";
                          // Alt (Option) + up/down moves them on the board, like the arrows
                          if (e.altKey) {
                            if (!reorderable || !upDown) return;
                            e.preventDefault();
                            move(slug, e.key === "ArrowUp" ? -1 : 1);
                            return;
                          }
                          // on their own, up/down (and Home/End) go from person to person
                          if (e.ctrlKey || e.metaKey || e.shiftKey || (!upDown && e.key !== "Home" && e.key !== "End")) return;
                          e.preventDefault();
                          stepPerson(e.currentTarget, e.key);
                        }}
                        className="min-w-0 truncate rounded-md text-left text-sm text-nice-black"
                      >
                        {name}
                      </button>
                      {unsaved && !isOpen && (
                        <span title="Details edited but not saved" className="flex shrink-0 items-center gap-1 text-[12px] text-amber-700">
                          <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />
                          <span className="max-sm:sr-only">not saved</span>
                        </span>
                      )}
                      <span className={`ml-auto shrink-0 text-[12px] sm:hidden ${count.tone}`}>{count.text}</span>
                    </div>
                    <div className="mt-0.5 flex gap-x-3 sm:hidden">
                      {dateCell(slug, m, "last_check_in")}
                      {dateCell(slug, m, "last_test_shoot")}
                    </div>
                  </div>

                  {/* fixed widths, so each date lines up in its own column */}
                  <span className="hidden sm:block w-32 shrink-0 text-right">{dateCell(slug, m, "last_check_in")}</span>
                  <span className="hidden sm:block w-28 shrink-0 text-right">{dateCell(slug, m, "last_test_shoot")}</span>
                  <span className={`hidden sm:block w-20 shrink-0 text-right text-[12px] ${count.tone}`}>{count.text}</span>
                  <ChevronIcon
                    dir={isOpen ? "down" : "right"}
                    className="size-3.5 shrink-0 text-neutral-400"
                  />
                </div>

                {isOpen && (
                  <div
                    id={`panel-${slug}`}
                    className={`pr-1 pb-4 pt-1 ${reorderable ? "sm:pl-8 sm:pointer-coarse:pl-16" : "sm:pl-9"}`}
                  >
                    {/* the details exactly as the public profile shows them */}
                    {draft ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void saveDetails(slug);
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== "Escape") return;
                          // Escape cancels the edit (asking first if anything changed), and
                          // stops there: the row stays open
                          e.preventDefault();
                          e.stopPropagation();
                          if (!unsaved) {
                            stopEditing(slug);
                            focusEdit(slug);
                          } else
                            void discardEdits([slug]).then((ok) => {
                              if (!ok) return;
                              // The row stays open: Forward goes where it went before the question.
                              restoreForward();
                              focusEdit(slug);
                            });
                        }}
                        aria-label={`Details for ${name}`}
                        className="mb-4 rounded-lg border border-nice-border bg-neutral-50/70 p-3 sm:p-4"
                      >
                        <label htmlFor={`name-${slug}`} className="label text-xs">
                          Name on the site
                        </label>
                        <input
                          id={`name-${slug}`}
                          value={draft.full_name}
                          onChange={(e) => setDrafts((d) => ({ ...d, [slug]: { ...d[slug], full_name: e.target.value } }))}
                          placeholder={slug}
                          autoComplete="off"
                          enterKeyHint="done"
                          autoFocus
                          className="field field-sm mb-3 sm:w-64"
                        />
                        <div className="mb-3 grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-4">
                          {MEASUREMENT_FIELDS.map((f) => {
                            const v = draft.measurements[f.key] || "";
                            const showCm = f.cm && looksNumeric(v);
                            return (
                              <div key={f.key}>
                                <label htmlFor={`${f.key}-${slug}`} className="label text-xs">
                                  {f.label}
                                </label>
                                <div className="relative">
                                  <input
                                    id={`${f.key}-${slug}`}
                                    value={v}
                                    onChange={(e) =>
                                      setDrafts((d) => ({
                                        ...d,
                                        [slug]: {
                                          ...d[slug],
                                          measurements: { ...d[slug].measurements, [f.key]: e.target.value },
                                        },
                                      }))
                                    }
                                    placeholder={f.hint}
                                    inputMode={f.numeric ? "decimal" : undefined}
                                    list={f.key === "hair" ? "hair-colours" : f.key === "eyes" ? "eye-colours" : undefined}
                                    autoComplete="off"
                                    enterKeyHint="done"
                                    className={`field field-sm ${showCm ? "pr-9" : ""}`}
                                  />
                                  {showCm && (
                                    <span
                                      aria-hidden
                                      className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-neutral-500"
                                    >
                                      cm
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <p className="hint mb-3">Anything left blank is left off their profile.</p>
                        <div className="flex items-center gap-2">
                          <button type="submit" disabled={savingDetails === slug} className="btn btn-primary btn-sm">
                            {savingDetails === slug && <Spinner />}
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              stopEditing(slug);
                              focusEdit(slug);
                            }}
                            className="btn btn-ghost btn-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3 text-[12px]">
                        {MEASUREMENT_FIELDS.filter((f) => m.measurements?.[f.key]).map((f) => (
                          <span key={f.key} className="text-nice-black">
                            <span className="text-neutral-500">{f.label.toLowerCase()} </span>
                            {/* older entries were saved as a bare "81": show every cm field the same way */}
                            {f.cm ? withCm(m.measurements?.[f.key]) : m.measurements?.[f.key]}
                          </span>
                        ))}
                        {!MEASUREMENT_FIELDS.some((f) => m.measurements?.[f.key]) && (
                          <span className="text-neutral-500">No details yet</span>
                        )}
                        <button
                          type="button"
                          id={`edit-${slug}`}
                          onClick={() => startEditing(slug, m)}
                          className="relative rounded text-[12px] text-neutral-500 underline underline-offset-2 hover:text-nice-black max-sm:before:absolute max-sm:before:-inset-x-2 max-sm:before:-inset-y-3"
                        >
                          Edit details
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      {boardIndex >= 0 ? (
                        <a
                          href={`https://nicepeople.au/${slug}`}
                          target="_blank"
                          rel="noreferrer"
                          className="relative inline-flex items-center gap-1 rounded-md text-[12px] text-neutral-500 hover:text-nice-black max-sm:before:absolute max-sm:before:-inset-x-1 max-sm:before:-inset-y-3"
                        >
                          nicepeople.au/{slug}
                          <ExternalIcon />
                        </a>
                      ) : (
                        <span className="text-[12px] text-neutral-500">Not on the site</span>
                      )}
                      <span className="flex-1" />
                      {reorderable && (
                        <label className="flex items-center gap-1.5 text-[12px] text-neutral-500">
                          Position
                          <select
                            value={boardIndex}
                            onChange={(e) => moveTo(slug, Number(e.target.value))}
                            className="field field-sm w-auto py-0 pl-2 pr-7 tabular-nums"
                          >
                            {manifest.board.map((_, i) => (
                              <option key={i} value={i}>
                                {i + 1}
                              </option>
                            ))}
                          </select>
                          of {manifest.board.length}
                        </label>
                      )}
                      {tab === "live" ? (
                        <button
                          type="button"
                          onClick={() => void setLive(slug, false)}
                          disabled={busy.has(slug)}
                          className="btn btn-secondary btn-sm"
                        >
                          {busy.has(slug) && <Spinner />}
                          Move to Pending
                        </button>
                      ) : (
                        <>
                          {m.photos.length === 0 && <span className="hint">Add a photo to make them live</span>}
                          <button
                            type="button"
                            onClick={() => void setLive(slug, true)}
                            disabled={m.photos.length === 0 || busy.has(slug)}
                            className="btn btn-primary btn-sm"
                          >
                            {busy.has(slug) && <Spinner />}
                            {(() => {
                              const at = lastPosition(slug);
                              return at !== undefined && at < manifest.board.length
                                ? `Make live at no. ${at + 1}`
                                : "Make live";
                            })()}
                          </button>
                        </>
                      )}
                    </div>

                    <div
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes("Files")) {
                          e.preventDefault();
                          setDropTarget(slug);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null);
                      }}
                      onDrop={(e) => {
                        // photos dragged for reordering carry no files, so leave those alone
                        if (!e.dataTransfer.files?.length) return;
                        e.preventDefault();
                        setDropTarget(null);
                        upload(slug, e.dataTransfer.files);
                      }}
                      className={`flex flex-wrap gap-1.5 rounded-md transition-colors ${
                        dropTarget === slug ? "outline outline-2 outline-dashed outline-neutral-400 bg-neutral-50" : ""
                      }`}
                    >
                      {m.photos.map((file, pi) => (
                        <PhotoTile
                          key={file}
                          src={urls[`models/${slug}/${file}`]}
                          index={pi}
                          count={m.photos.length}
                          personName={name}
                          live={boardIndex >= 0}
                          dropSide={photoDrop?.slug === slug && photoDrop.file === file ? photoDrop.side : null}
                          onMoveEarlier={() => movePhoto(slug, file, -1)}
                          onMoveLater={() => movePhoto(slug, file, 1)}
                          onMakeFirst={() => makeFirst(slug, file)}
                          onRemove={() => removePhoto(slug, file)}
                          onView={() => setViewing({ slug, index: pi })}
                          onDragStart={(e) => {
                            dragPhoto.current = { slug, file };
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", file);
                          }}
                          onDragOver={(e) => {
                            // files from the computer are for the whole set, not this photo
                            if (dragPhoto.current?.slug !== slug) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            const box = e.currentTarget.getBoundingClientRect();
                            const side = e.clientX < box.left + box.width / 2 ? "before" : "after";
                            if (photoDrop?.slug !== slug || photoDrop.file !== file || photoDrop.side !== side) {
                              setPhotoDrop({ slug, file, side });
                            }
                          }}
                          onDrop={(e) => {
                            if (dragPhoto.current?.slug !== slug) return;
                            e.preventDefault();
                            const box = e.currentTarget.getBoundingClientRect();
                            dropPhoto(slug, file, e.clientX < box.left + box.width / 2 ? "before" : "after");
                          }}
                          onDragEnd={() => {
                            dragPhoto.current = null;
                            setPhotoDrop(null);
                          }}
                        />
                      ))}

                      {pendingPhotos
                        // once the real photo is showing, its faded tile steps aside
                        .filter((up) => up.slug === slug && !(up.savedAs && m.photos.includes(up.savedAs) && urls[`models/${slug}/${up.savedAs}`]))
                        .map((up) => (
                          <div key={up.id} className="relative" data-pending>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={up.preview}
                              alt=""
                              className={`w-[72px] h-[100px] object-cover rounded-[4px] bg-neutral-100 ${
                                up.failed ? "opacity-30 grayscale" : "opacity-40"
                              }`}
                            />
                            <div className="absolute inset-0 flex items-center justify-center">
                              {up.failed ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    focusPast(e.currentTarget, "Try");
                                    retryPending(up.id);
                                  }}
                                  title={`${up.file.name} did not upload`}
                                  aria-label={`Try ${up.file.name} again`}
                                  className="btn btn-secondary btn-sm px-2.5 text-red-600"
                                >
                                  Retry
                                </button>
                              ) : (
                                <span className="w-5 h-5 rounded-full border-2 border-neutral-300 border-t-neutral-700 animate-spin" />
                              )}
                            </div>
                            {up.failed && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  focusPast(e.currentTarget, "Discard");
                                  discardPending(up.id);
                                }}
                                aria-label={`Discard ${up.file.name}`}
                                title="Discard this photo"
                                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-500 hover:border-neutral-400 hover:text-nice-black before:absolute before:-inset-2"
                              >
                                <CrossIcon className="size-3" />
                              </button>
                            )}
                          </div>
                        ))}

                      <label
                        title="Add photos"
                        className="grid h-[100px] w-[72px] cursor-pointer place-items-center rounded-[4px] border border-dashed border-neutral-300 text-neutral-400 transition-colors hover:border-neutral-500 hover:text-nice-black has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-nice-black"
                      >
                        <PlusIcon className="size-5" />
                        <span className="sr-only">Add photos of {name}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            upload(slug, e.target.files);
                            e.target.value = "";   // so the same file can be picked again
                          }}
                        />
                      </label>
                    </div>
                    {uploadNotes[slug] && (
                      <div className="mt-1 flex max-w-xl items-center gap-1">
                        <p role="alert" className="text-xs text-red-600">
                          {uploadNotes[slug]}
                        </p>
                        <IconButton aria-label="Hide this note" title="Hide" onClick={() => clearUploadNote(slug)} className="shrink-0">
                          <CrossIcon className="size-3.5" />
                        </IconButton>
                      </div>
                    )}
                    <div className="mt-3 flex justify-end sm:hidden">
                      <button type="button" onClick={() => toggleOpen(slug)} aria-label={`Close ${name}`} className="btn btn-ghost btn-sm">
                        Close
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {newSignings.length === 0 && hiddenSignings.length > 0 && (
          <div className="mt-6 -ml-3 flex items-center">{hiddenMenu("Hidden signings")}</div>
        )}

        {shown.length > 0 && (
          <p className="mt-6 text-[12px] text-neutral-500 pointer-coarse:hidden">
            <kbd className="font-sans">/</kbd> find · <kbd className="font-sans">↑↓</kbd> next person ·{" "}
            <kbd className="font-sans">S</kbd> spoke today ·{" "}
            <kbd className="font-sans">T</kbd> test shoot today
            {reorderable && <> · <kbd className="font-sans">Alt ↑↓</kbd> move</>} · <kbd className="font-sans">Esc</kbd> close all
          </p>
        )}

        {viewing && manifest.models[viewing.slug] && (
          <PhotoView
            name={manifest.models[viewing.slug].full_name || viewing.slug}
            photos={manifest.models[viewing.slug].photos.map((f) => urls[`models/${viewing.slug}/${f}`] ?? "")}
            index={Math.min(viewing.index, manifest.models[viewing.slug].photos.length - 1)}
            onIndex={(index) => setViewing({ slug: viewing.slug, index })}
            onClose={() => setViewing(null)}
          />
        )}

        <datalist id="hair-colours">
          {["Black", "Brown", "Brunette", "Blonde", "Red", "Auburn", "Grey", "White"].map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id="eye-colours">
          {["Brown", "Blue", "Green", "Hazel", "Grey"].map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      </main>
    </div>
  );
}
