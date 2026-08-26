"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { AdminNav } from "@/components/AdminNav";

/**
 * Website — the board exactly as it appears on nicepeople.au.
 *
 * Drag a model to move them up or down the board. Drag a photo to reorder
 * their profile. The first photo is the one that shows on the board page.
 * Nothing here touches the live site until Publish is pressed.
 */

interface Measurements {
  height?: string; chest?: string; waist?: string; hips?: string;
  shoe?: string; hair?: string; eyes?: string;
}
interface Model {
  name: string;
  full_name: string;
  photos: string[];
  measurements?: Measurements;
  last_check_in?: string;
  last_test_shoot?: string;
}

/** Exactly the fields the public profile shows, in the order it shows them. */
const MEASUREMENT_FIELDS: { key: keyof Measurements; label: string; hint: string }[] = [
  { key: "height", label: "Height", hint: "177cm" },
  { key: "chest", label: "Chest", hint: "83cm" },
  { key: "waist", label: "Waist", hint: "62cm" },
  { key: "hips", label: "Hips", hint: "85cm" },
  { key: "shoe", label: "Shoe", hint: "9" },
  { key: "hair", label: "Hair", hint: "blonde" },
  { key: "eyes", label: "Eyes", hint: "blue" },
];

/**
 * When something counts as overdue. These two numbers are the whole rule:
 * never shot with us, or shot longer ago than this. No grace period, and no
 * score, because a score needs a legend and hides the reason.
 */
const CHECK_IN_DAYS = 30;      // spoken to them this recently, or they have gone quiet
const TEST_SHOOT_DAYS = 180;   // shot this recently, or they are due another

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const daysSince = (d?: string) =>
  d ? Math.floor((Date.now() - new Date(d + "T00:00:00").getTime()) / 86400000) : null;

/** "12d" / "3mo" / "never" — short enough to sit in a list without shouting. */
function ago(d?: string) {
  const n = daysSince(d);
  if (n === null) return "never";
  if (n === 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 31) return `${n}d`;
  if (n < 365) return `${Math.round(n / 30)}mo`;
  return `${Math.floor(n / 365)}y`;
}
interface Manifest {
  version: number;
  published_version?: number;
  board: string[];
  waiting?: string[];
  models: Record<string, Model>;
}
/** A photo chosen but not yet on the board. The file is kept so it can be retried. */
interface PendingPhoto {
  id: string;
  slug: string;
  file: File;
  preview: string;
  failed?: boolean;
}

interface NewSigning {
  id: string;
  name: string;
  signed_on: string;
  days: number;
  photos: number;
}

/**
 * The two status chips.
 *
 * These flag differently on purpose. Never having shot someone IS the problem
 * worth seeing: it is the signing who gets excited and then hears nothing.
 * Never having LOGGED a check-in is just missing data, not neglect, so it stays
 * quiet until there is a real date to go stale. Otherwise every row is amber on
 * day one and the whole thing becomes wallpaper.
 */
/**
 * Two states, straight out of how Joel actually describes people: they have
 * either never shot with us, or they shot a while back and are due another.
 * No score, no grace period, no signing date needed.
 */
function needsTestShoot(m: Model) {
  const since = daysSince(m.last_test_shoot);
  return since === null || since > TEST_SHOOT_DAYS;
}

function goneQuiet(m: Model) {
  const n = daysSince(m.last_check_in);
  return n !== null && n > CHECK_IN_DAYS;   // never logged is not "quiet"
}

/** "today" and "yesterday" already read as time, the rest need "ago". */
function withAgo(d?: string) {
  const t = ago(d);
  return t === "today" || t === "yesterday" || t === "never" ? t : `${t} ago`;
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

/** The quick options offered when setting a date from the row. */
const WHEN: { label: string; value: () => string | null }[] = [
  { label: "Today", value: () => today() },
  { label: "Yesterday", value: () => daysAgo(1) },
  { label: "A few days ago", value: () => daysAgo(3) },
  { label: "About a week ago", value: () => daysAgo(7) },
  { label: "About a month ago", value: () => daysAgo(30) },
  { label: "Clear", value: () => null },
];

export default function WebsitePage() {
  const [authed, setAuthed] = useState(false);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // Several people can be open at once, and each stays open until it is
  // closed deliberately. Opening one used to close the last, which made
  // comparing two people or uploading to both impossible.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [dirtyLocal, setDirtyLocal] = useState(false);
  const [publishState, setPublishState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [publishMsg, setPublishMsg] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [tab, setTab] = useState<"live" | "waiting">("live");
  const [newSignings, setNewSignings] = useState<NewSigning[]>([]);
  const [error, setError] = useState("");
  /** Which row's date dropdown is open, if any. */
  const [menu, setMenu] = useState<{ slug: string; field: "last_check_in" | "last_test_shoot" } | null>(null);
  /** Which person's details are being edited, and the working copy. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ full_name: string; measurements: Measurements }>({
    full_name: "",
    measurements: {},
  });
  const [saving, setSaving] = useState(false);
  /** Photos currently uploading, shown straight away so the wait is visible. */
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  // Every upload on the page goes through one chain. Uploads used to be
  // serialised per press, which was enough when only one person could be open;
  // with several open it was easy to start two batches at once, and two
  // concurrent writes then fight over the board version.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const poll = useRef<number | null>(null);
  const dragModel = useRef<string | null>(null);
  const dragPhoto = useRef<{ slug: string; file: string } | null>(null);

  const load = useCallback(async () => {
    let res: Response;
    try {
      res = await fetch("/api/admin/website");
    } catch {
      setError("Could not reach the server. Check your connection.");
      return;
    }
    // Only a 401 means "log in". Anything else is a real fault and must say so,
    // rather than showing a login box that makes a working password look wrong.
    if (res.status === 401) {
      window.location.href = "/admin";
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      setError(err.error || `Could not load the board (${res.status}).`);
      return;
    }
    const data = await res.json();
    setManifest(data.manifest);
    setUrls(data.urls || {});
    setNewSignings(data.newSignings || []);
    setAuthed(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // the date dropdown closes when you click anywhere else, or press Escape
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-datemenu]")) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    // a frame's delay, or the click that opened it would close it again
    const t = setTimeout(() => {
      document.addEventListener("mousedown", onDown);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // the photo links are signed and expire after an hour, so a tab left open
  // would fill with broken images. refresh on return, and on a slow timer.
  useEffect(() => {
    if (!authed) return;
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    const t = setInterval(load, 40 * 60 * 1000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(t);
    };
  }, [authed, load]);

  // Escape closes everything that is open. Nothing else does: clicking another
  // person, or anywhere on the page, leaves open panels exactly as they were.
  useEffect(() => {
    if (open.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // let the date dropdown and the name editor take Escape for themselves
      if (menu || editing) return;
      setOpen(new Set());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, menu, editing]);

  const toggleOpen = (slug: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });


  const patch = async (body: Record<string, unknown>) => {
    setError("");
    const res = await fetch("/api/admin/website", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "That did not save. Please try again.");
      load();
      return false;
    }
    setDirtyLocal(true);
    return true;
  };

  /** Move a name up or down. Drag does not work on phones, so this is the real control. */
  const move = async (slug: string, dir: -1 | 1) => {
    // Ordering is only meaningful against the full board. With a filter on,
    // positions in the visible list do not map to positions on the site.
    if (onlyOverdue || tab !== "live") return;
    if (!manifest) return;
    const next = [...manifest.board];
    const i = next.indexOf(slug);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setManifest({ ...manifest, board: next });
    await patch({ board: next });
  };

  const setLive = async (slug: string, live: boolean) => {
    if (!manifest) return;
    // Move them across on screen straight away. This used to wait for the
    // save AND the full board reload that follows it, which is a few seconds
    // of a button doing visibly nothing, and that reads as broken. The server
    // does exactly this: out of both lists, then onto the end of one.
    const before = manifest;
    setBusy(slug);
    setManifest({
      ...manifest,
      board: live
        ? [...manifest.board.filter((x) => x !== slug), slug]
        : manifest.board.filter((x) => x !== slug),
      waiting: live
        ? (manifest.waiting || []).filter((x) => x !== slug)
        : [...(manifest.waiting || []).filter((x) => x !== slug), slug],
    });
    const ok = await patch({ slug, live });
    setBusy("");
    if (ok) load();
    else setManifest(before);   // patch() has already said why
  };

  const addPerson = async (n: NewSigning) => {
    setBusy(n.id);
    const ok = await patch({ createFromSubmission: n.id });
    setBusy("");
    if (ok) {
      setTab("waiting");
      load();
    }
  };

  const dismissSigning = async (n: NewSigning) => {
    if (!confirm(`Stop showing ${n.name} here?\n\nUse this if they are already on the site under another name, or are not going ahead.`))
      return;
    setNewSignings((cur) => cur.filter((x) => x.id !== n.id));   // gone immediately
    const ok = await patch({ dismiss: n.name });
    if (ok) load();
    else setNewSignings((cur) => [n, ...cur]);
  };

  // ---- board order ----
  const dropModel = async (target: string) => {
    const from = dragModel.current;
    dragModel.current = null;
    if (!manifest || !from || from === target) return;
    if (onlyOverdue || tab !== "live") return;
    const next = manifest.board.filter((s) => s !== from);
    next.splice(next.indexOf(target), 0, from);
    setManifest({ ...manifest, board: next });
    await patch({ board: next });
  };

  // ---- photo order ----
  const dropPhoto = async (slug: string, target: string) => {
    const held = dragPhoto.current;
    dragPhoto.current = null;
    if (!manifest || !held || held.slug !== slug || held.file === target) return;
    const photos = manifest.models[slug].photos.filter((p) => p !== held.file);
    photos.splice(photos.indexOf(target), 0, held.file);
    const models = { ...manifest.models, [slug]: { ...manifest.models[slug], photos } };
    setManifest({ ...manifest, models });
    await patch({ slug, photos });
  };

  const setDate = async (
    slug: string,
    field: "last_check_in" | "last_test_shoot",
    value: string | null
  ) => {
    if (!manifest) return;
    setMenu(null);
    const next = { ...manifest.models[slug] };
    if (value) next[field] = value;
    else delete next[field];
    setManifest({ ...manifest, models: { ...manifest.models, [slug]: next } });
    await patch({ slug, [field]: value });
  };

  /** Nudge a photo one place earlier. Dragging does not work on a phone. */
  const movePhoto = async (slug: string, file: string, dir: -1 | 1) => {
    if (!manifest) return;
    const photos = [...manifest.models[slug].photos];
    const i = photos.indexOf(file);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= photos.length) return;
    [photos[i], photos[j]] = [photos[j], photos[i]];
    const models = { ...manifest.models, [slug]: { ...manifest.models[slug], photos } };
    setManifest({ ...manifest, models });
    await patch({ slug, photos });
  };

  const makeFirst = async (slug: string, file: string) => {
    if (!manifest) return;
    const photos = [file, ...manifest.models[slug].photos.filter((p) => p !== file)];
    const models = { ...manifest.models, [slug]: { ...manifest.models[slug], photos } };
    setManifest({ ...manifest, models });
    await patch({ slug, photos });
  };

  /**
   * Remove a photo.
   *
   * It disappears at once and the others close the gap, because waiting on a
   * round trip to see whether a click worked makes tidying up a set of photos
   * feel broken. If the server refuses, it comes back and says why.
   */
  const removePhoto = async (slug: string, file: string) => {
    if (!manifest) return;
    setError("");
    const before = manifest.models[slug].photos;
    const models = {
      ...manifest.models,
      [slug]: { ...manifest.models[slug], photos: before.filter((p) => p !== file) },
    };
    setManifest({ ...manifest, models });

    try {
      const res = await fetch(`/api/admin/website?slug=${slug}&file=${encodeURIComponent(file)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "That photo could not be removed.");
        setManifest((m) =>
          m ? { ...m, models: { ...m.models, [slug]: { ...m.models[slug], photos: before } } } : m
        );
        return;
      }
      setDirtyLocal(true);
    } catch {
      setError("That photo could not be removed. Check your connection.");
      setManifest((m) =>
        m ? { ...m, models: { ...m.models, [slug]: { ...m.models[slug], photos: before } } } : m
      );
    }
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
   * Returns null on success, or the reason it failed.
   */
  const sendOne = async (entry: PendingPhoto): Promise<string | null> => {
    let ready: File;
    try {
      ready = await shrinkForUpload(entry.file);
    } catch (e) {
      if (e instanceof UnreadableImage && isHeic(entry.file)) {
        return `${entry.file.name} is a HEIC photo this browser cannot open. On the iPhone, Settings › Camera › Formats › Most Compatible, or export it as a JPEG.`;
      }
      return `${entry.file.name} could not be read.`;
    }
    if (ready.size > MAX_UPLOAD_BYTES) {
      return `${entry.file.name} is still ${(ready.size / 1024 / 1024).toFixed(1)}MB after shrinking. Export it as a JPEG and try again.`;
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 800));
      const fd = new FormData();
      fd.append("slug", entry.slug);
      fd.append("files", ready);
      try {
        const res = await fetch("/api/admin/website", { method: "POST", body: fd });
        if (res.ok) return null;
        if (res.status === 401) {
          window.location.assign("/admin");
          return "Signed out.";
        }
        const data = await res.json().catch(() => ({}));
        // anything below 500 is a refusal: trying again would only repeat it
        if (res.status < 500) return data.error || `${entry.file.name} was refused.`;
        if (attempt) return data.error || `${entry.file.name} did not upload.`;
      } catch {
        if (attempt) return `${entry.file.name} did not upload. Check your connection.`;
      }
    }
    return `${entry.file.name} did not upload.`;
  };

  /** Run a batch of already-queued tiles, one at a time. */
  const runBatch = async (entries: PendingPhoto[]) => {
    const failures: string[] = [];
    let saved = 0;
    for (const entry of entries) {
      const failure = await sendOne(entry);
      if (failure) {
        failures.push(failure);
        setPendingPhotos((p) => p.map((x) => (x.id === entry.id ? { ...x, failed: true } : x)));
      } else {
        saved++;
        URL.revokeObjectURL(entry.preview);
        setPendingPhotos((p) => p.filter((x) => x.id !== entry.id));
      }
    }
    if (failures.length) {
      // one specific reason is more useful than a count; several means the
      // count matters more, and each faded tile can be tried again
      setError(
        failures.length === 1
          ? failures[0]
          : `${failures.length} photos did not upload. Tap a faded photo to try it again.`
      );
    }
    // reload once for the whole batch, not once per photo
    if (saved) {
      setDirtyLocal(true);
      await load();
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
      setError(`${rejected} file${rejected === 1 ? "" : "s"} skipped: only images can be added.`);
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
    setError("");
    setPendingPhotos((p) => p.map((x) => (x.id === id ? { ...x, failed: false } : x)));
    enqueue([entry]);
  };

  /** Give up on a failed tile. */
  const discardPending = (id: string) => {
    setPendingPhotos((p) => {
      const gone = p.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.id !== id);
    });
  };

  /**
   * Watch a build through to the end.
   *
   * The build records the board version it published, so the site is known to
   * be up to date the moment that number reaches the one we asked for. Saying
   * "publishing…" and stopping there is what let a broken pipeline look
   * healthy for a day.
   */
  const watchPublish = (target: number, startedNow: boolean) => {
    const startedAt = Date.now();
    // Without a GitHub token nothing starts the build: it waits for GitHub's
    // scheduled check, which is set to every 5 minutes but measured at 29 to 53
    // minutes apart. So a long wait here is normal and must not be reported as
    // a fault. With a token the build starts at once and only needs minutes.
    const limit = startedNow ? 20 : 75;
    if (poll.current) window.clearInterval(poll.current);
    const stop = () => {
      if (poll.current) window.clearInterval(poll.current);
      poll.current = null;
    };
    poll.current = window.setInterval(async () => {
      let status: { published: number | null } | null = null;
      try {
        const res = await fetch("/api/admin/website/publish");
        if (res.ok) status = await res.json();
      } catch {
        return;   // a blip mid-build is not a failure; keep waiting
      }
      if (status && typeof status.published === "number" && status.published >= target) {
        stop();
        setPublishState("done");
        setPublishMsg("Published. The site is live.");
        setDirtyLocal(false);
        load();
        return;
      }
      const mins = Math.floor((Date.now() - startedAt) / 60000);
      if (mins >= limit) {
        stop();
        // still not a fault: it publishes on its own once GitHub runs
        setPublishState(startedNow ? "error" : "idle");
        setPublishMsg(
          startedNow
            ? "The build has not finished after 20 minutes. Something is wrong with it."
            : "Still waiting on GitHub. It will publish on its own; check back later."
        );
        return;
      }
      const waiting = startedNow ? "Building the site" : "Waiting for GitHub to start the build";
      setPublishMsg(mins < 1 ? `${waiting}…` : `${waiting}… ${mins} min`);
    }, 10000);
  };

  const publish = async () => {
    setPublishState("running");
    setPublishMsg("Starting the build…");
    let res: Response;
    try {
      res = await fetch("/api/admin/website/publish", { method: "POST" });
    } catch {
      setPublishState("error");
      setPublishMsg("Could not reach the server. Check your connection.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setPublishState("error");
      setPublishMsg(data.error || "Could not publish. Please try again.");
      return;
    }
    if (data.upToDate) {
      setPublishState("done");
      setPublishMsg(data.message || "Everything is already on the site.");
      setDirtyLocal(false);
      return;
    }
    setPublishMsg(data.message || "Building the site…");
    watchPublish(data.version, Boolean(data.started));
  };

  // never leave a build being watched, or an upload half sent, behind a closed tab
  useEffect(() => {
    return () => {
      if (poll.current) window.clearInterval(poll.current);
    };
  }, []);

  useEffect(() => {
    const pending = pendingPhotos.filter((x) => !x.failed).length;
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pendingPhotos]);


  if (!manifest) {
    return (
      <div className="min-h-screen bg-white text-neutral-800">
        <div className="border-b border-neutral-100">
          <div className="max-w-4xl mx-auto px-5 sm:px-8 py-3">
            <AdminNav current="/admin/website" />
          </div>
        </div>
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-16 text-center">
          {error ? (
            <>
              <p className="text-[13px] text-red-600 mb-3">{error}</p>
              <button
                onClick={() => {
                  setError("");
                  load();
                }}
                className="text-[13px] px-3 py-1.5 rounded-md bg-neutral-900 text-white hover:bg-neutral-700"
              >
                Try again
              </button>
            </>
          ) : (
            <p className="text-[13px] text-neutral-400">Loading…</p>
          )}
        </div>
      </div>
    );
  }

  // a reload must not lose the fact that the live site is behind
  const dirty = dirtyLocal || manifest.version !== (manifest.published_version ?? -1);
  const totalPhotos = manifest.board.reduce((n, s) => n + (manifest.models[s]?.photos.length || 0), 0);

  const isOverdue = (m?: Model) => !!m && (needsTestShoot(m) || goneQuiet(m));
  const overdue = [...manifest.board, ...(manifest.waiting || [])].filter((s) =>
    isOverdue(manifest.models[s])
  );
  // longest-neglected first, so the list itself does the remembering
  /**
   * The two dates, shown inline and editable from the row itself.
   * Opening someone just to say "spoke to them" was too much friction, and
   * friction is what stops this kind of tracking being kept up.
   */
  const props = (slug: string, m: Model) => {
    const cell = (
      field: "last_check_in" | "last_test_shoot",
      text: string,
      warn: boolean
    ) => {
      const isOpen = menu?.slug === slug && menu?.field === field;
      return (
        <span key={field} className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenu(isOpen ? null : { slug, field });
            }}
            className={`text-[12px] whitespace-nowrap rounded px-1 -mx-1 py-0.5 transition-colors hover:bg-neutral-200/70 ${
              warn ? "text-amber-600" : "text-neutral-400"
            } ${isOpen ? "bg-neutral-200/70" : ""}`}
          >
            {text}
          </button>
          {isOpen && (
            <div
              data-datemenu
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 z-30 w-48 rounded-md border border-neutral-200 bg-white shadow-lg py-1"
            >
              <p className="px-3 py-1 text-[11px] text-neutral-400">
                {field === "last_check_in" ? "When did we last speak?" : "When did they last shoot?"}
              </p>
              {WHEN.map((w) => (
                <button
                  key={w.label}
                  onClick={() => setDate(slug, field, w.value())}
                  className={`w-full text-left px-3 py-1.5 text-[13px] hover:bg-neutral-100 transition-colors ${
                    w.label === "Clear" ? "text-neutral-400" : "text-neutral-700"
                  }`}
                >
                  {w.label}
                </button>
              ))}
              <label className="flex items-center gap-2 px-3 py-1.5 text-[13px] text-neutral-700 hover:bg-neutral-100 cursor-pointer">
                <span className="shrink-0">On</span>
                <input
                  type="date"
                  max={today()}
                  defaultValue={m[field] || today()}
                  onChange={(e) => e.target.value && setDate(slug, field, e.target.value)}
                  className="flex-1 min-w-0 text-[12px] border border-neutral-200 rounded px-1 py-0.5"
                />
              </label>
            </div>
          )}
        </span>
      );
    };
    return (
      <>
        {cell(
          "last_check_in",
          m.last_check_in ? `spoke ${withAgo(m.last_check_in)}` : "not contacted yet",
          goneQuiet(m)
        )}
        {needsTestShoot(m)
          ? onlyOverdue
            ? cell("last_test_shoot", "book a test", true)
            : null
          : m.last_test_shoot
          ? cell("last_test_shoot", `shot ${withAgo(m.last_test_shoot)}`, false)
          : null}
      </>
    );
  };

  const startEditing = (slug: string, m: Model) => {
    setEditing(slug);
    setDraft({ full_name: m.full_name || "", measurements: { ...(m.measurements || {}) } });
  };

  const saveDetails = async (slug: string) => {
    setSaving(true);
    const ok = await patch({
      slug,
      full_name: draft.full_name,
      measurements: draft.measurements,
    });
    setSaving(false);
    if (ok) {
      setEditing(null);
      load();
    }
  };

  const waiting = manifest.waiting || [];
  const source = tab === "live" ? manifest.board : waiting;
  // longest without a shoot first, so you start at the top and work down
  const shown = onlyOverdue
    ? [...overdue]
        .filter((s) => source.includes(s))
        .sort(
          (a, b) =>
            (daysSince(manifest.models[b].last_test_shoot) ?? 99999) -
            (daysSince(manifest.models[a].last_test_shoot) ?? 99999)
        )
    : source;

  return (
    <div className="min-h-screen bg-white text-neutral-800">
      {/* quiet header: title, breadcrumb, one primary action */}
      <div className="sticky top-0 z-20 bg-white/85 backdrop-blur border-b border-neutral-100">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-3 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <AdminNav current="/admin/website" />
            <p className="text-[12px] text-neutral-400 mt-0.5 truncate">
              {manifest.board.length} live · {waiting.length} pending · {totalPhotos} photos
              {dirty && <span className="text-amber-600"> · not published yet</span>}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {publishMsg && (
              <span
                className={`hidden sm:block text-[12px] ${
                  publishState === "error"
                    ? "text-red-500"
                    : publishState === "done"
                    ? "text-emerald-600"
                    : "text-neutral-400"
                }`}
              >
                {publishMsg}
              </span>
            )}
            <button
              onClick={publish}
              disabled={publishState === "running"}
              className={`px-3.5 py-1.5 rounded-md text-[13px] font-medium transition-colors disabled:opacity-50 ${
                dirty
                  ? "bg-neutral-900 text-white hover:bg-neutral-700"
                  : "text-neutral-400 hover:bg-neutral-100"
              }`}
            >
              {publishState === "running" ? "Publishing…" : "Publish"}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-6">
        {/* tabs read as quiet text, underlined when active */}
        <div className="flex items-center gap-5 border-b border-neutral-100 mb-5">
          {([
            ["live", `Live`, manifest.board.length],
            ["waiting", `Pending`, waiting.length],
          ] as const).map(([key, label, count]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                setOpen(new Set());
              }}
              className={`pb-2.5 -mb-px text-[13px] border-b-2 transition-colors ${
                tab === key
                  ? "border-neutral-800 text-neutral-800 font-medium"
                  : "border-transparent text-neutral-400 hover:text-neutral-700"
              }`}
            >
              {label} <span className="text-neutral-300">{count}</span>
            </button>
          ))}
          <span className="flex-1" />
          {overdue.length > 0 && (
            <button
              onClick={() => setOnlyOverdue(!onlyOverdue)}
              className={`pb-2.5 -mb-px text-[13px] border-b-2 transition-colors ${
                onlyOverdue
                  ? "border-amber-500 text-amber-600 font-medium"
                  : "border-transparent text-neutral-400 hover:text-neutral-700"
              }`}
            >
              Book a test <span className="text-neutral-300">{overdue.length}</span>
            </button>
          )}
        </div>

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-md bg-red-50 text-[13px] text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button onClick={() => setError("")} className="text-red-400 hover:text-red-700 shrink-0">
              ×
            </button>
          </div>
        )}

        {newSignings.length > 0 && (
          <div className="mb-5 rounded-md border border-neutral-150 bg-neutral-50 px-3.5 py-3">
            <p className="text-[13px] text-neutral-700">
              {newSignings.length} signed{" "}
              {newSignings.length === 1 ? "agreement is" : "agreements are"} not set up here yet
            </p>
            <p className="text-[12px] text-neutral-400 mt-0.5 mb-2.5">
              Adding them brings their photos and measurements across, into Pending.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {newSignings.map((n) => (
                <span
                  key={n.id}
                  className="group/chip inline-flex items-center rounded-md border border-neutral-200 bg-white text-[12px] overflow-hidden"
                >
                  <button
                    onClick={() => addPerson(n)}
                    disabled={busy === n.id}
                    className="pl-2.5 pr-2 py-1 hover:bg-neutral-100 transition-colors disabled:opacity-50"
                    title={`signed ${n.signed_on}`}
                  >
                    {busy === n.id ? "adding…" : n.name}
                    <span className="text-neutral-400 ml-1.5">
                      {n.photos > 0 ? `${n.photos} photos` : "no photos"}
                    </span>
                  </button>
                  <button
                    onClick={() => dismissSigning(n)}
                    aria-label={`stop showing ${n.name}`}
                    title="already on the site, or not going ahead"
                    className="px-1.5 py-1 text-neutral-300 hover:text-neutral-700 hover:bg-neutral-100"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {tab === "waiting" && (
          <p className="text-[12px] text-neutral-400 mb-2">
            Not showing on the site. Newly signed models land here, as does anyone you move off
            the site. Nothing is deleted.
          </p>
        )}

        {shown.length === 0 && (
          <p className="text-[13px] text-neutral-400 py-8 text-center">
            {tab === "waiting" ? "Nothing pending. Everyone signed is live." : "Nobody live yet."}
          </p>
        )}

        <div>
          {shown.map((slug, i) => {
            const m = manifest.models[slug];
            if (!m) return null;
            const first = m.photos[0];
            const isOpen = open.has(slug);
            const boardIndex = manifest.board.indexOf(slug);
            return (
              <div key={slug} data-model={slug} className="border-b border-neutral-100 last:border-0">
                <div
                  draggable={tab === "live" && !onlyOverdue}
                  onDragStart={() => (dragModel.current = slug)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropModel(slug)}
                  onClick={() => toggleOpen(slug)}
                  className="group flex items-center gap-2 sm:gap-3 py-1.5 pr-1 rounded-md hover:bg-neutral-50 cursor-pointer select-none transition-colors"
                >
                  {/* handle + arrows: invisible until hover on desktop, always there on touch */}
                  <span className="flex items-center shrink-0 w-11 sm:w-12">
                    {tab === "live" && !onlyOverdue ? (
                      <>
                        <span
                          aria-hidden
                          className="hidden sm:block text-neutral-300 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab leading-none select-none px-0.5"
                          title="drag to reorder"
                        >
                          ⠿
                        </span>
                        <span className="flex flex-col sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              move(slug, -1);
                            }}
                            disabled={boardIndex === 0}
                            aria-label="move up"
                            className="w-6 h-4 text-[9px] text-neutral-400 hover:text-neutral-800 disabled:opacity-20 leading-none"
                          >
                            ▲
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              move(slug, 1);
                            }}
                            disabled={boardIndex === manifest.board.length - 1}
                            aria-label="move down"
                            className="w-6 h-4 text-[9px] text-neutral-400 hover:text-neutral-800 disabled:opacity-20 leading-none"
                          >
                            ▼
                          </button>
                        </span>
                      </>
                    ) : (
                      <span className="text-[12px] text-neutral-300 tabular-nums pl-1">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    )}
                  </span>

                  {first && urls[`models/${slug}/${first}`] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={urls[`models/${slug}/${first}`]}
                      alt=""
                      className="w-6 h-8 shrink-0 object-cover rounded-[3px] bg-neutral-100"
                    />
                  ) : (
                    <div className="w-6 h-8 shrink-0 rounded-[3px] bg-neutral-100" />
                  )}

                  <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-[14px] text-neutral-800 truncate">{m.full_name || slug}</span>
                      <span className="hidden sm:inline text-[12px] text-neutral-300 truncate">{slug}</span>
                    </div>
                    <div className="flex gap-3 sm:hidden mt-0.5">{props(slug, m)}</div>
                  </div>

                  <span className="hidden sm:flex items-center gap-4 shrink-0">{props(slug, m)}</span>
                  <span
                    className={`hidden sm:block text-[12px] w-20 text-right shrink-0 ${
                      pendingPhotos.some((u) => u.slug === slug && !u.failed)
                        ? "text-neutral-700"
                        : m.photos.length === 0
                        ? "text-amber-600"
                        : "text-neutral-500"
                    }`}
                  >
                    {pendingPhotos.some((u) => u.slug === slug && !u.failed)
                      ? `adding ${pendingPhotos.filter((u) => u.slug === slug && !u.failed).length}…`
                      : m.photos.length === 0
                      ? "no photos"
                      : `${m.photos.length} photos`}
                  </span>
                  <span className="text-[12px] text-neutral-300 shrink-0 w-4 text-center">
                    {isOpen ? "⌄" : "›"}
                  </span>
                </div>

                {isOpen && (
                  <div className="pl-2 sm:pl-14 pr-1 pb-4">
                    {/* the details exactly as the public profile shows them */}
                    {editing === slug ? (
                      <div className="mb-4 rounded-md border border-neutral-200 bg-neutral-50/70 p-3">
                        <label className="block mb-3">
                          <span className="block text-[11px] text-neutral-400 mb-1">
                            Name on the site
                          </span>
                          <input
                            value={draft.full_name}
                            onChange={(e) => setDraft({ ...draft, full_name: e.target.value })}
                            placeholder={slug}
                            className="w-full sm:w-64 text-[13px] px-2 py-1.5 rounded border border-neutral-200 bg-white focus:outline-none focus:border-neutral-400"
                          />
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                          {MEASUREMENT_FIELDS.map((f) => (
                            <label key={f.key} className="block">
                              <span className="block text-[11px] text-neutral-400 mb-1">{f.label}</span>
                              <input
                                value={draft.measurements[f.key] || ""}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    measurements: { ...draft.measurements, [f.key]: e.target.value },
                                  })
                                }
                                placeholder={f.hint}
                                className="w-full text-[13px] px-2 py-1.5 rounded border border-neutral-200 bg-white focus:outline-none focus:border-neutral-400"
                              />
                            </label>
                          ))}
                        </div>
                        <p className="text-[11px] text-neutral-400 mb-2.5">
                          Anything left blank is simply left off their profile.
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => saveDetails(slug)}
                            disabled={saving}
                            className="text-[12px] px-3 py-1 rounded-md bg-neutral-900 text-white hover:bg-neutral-700 transition-colors disabled:opacity-50"
                          >
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            onClick={() => setEditing(null)}
                            className="text-[12px] px-3 py-1 rounded-md text-neutral-500 hover:bg-neutral-100 transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3 text-[12px]">
                        {MEASUREMENT_FIELDS.filter((f) => m.measurements?.[f.key]).map((f) => (
                          <span key={f.key} className="text-neutral-500">
                            <span className="text-neutral-400">{f.label.toLowerCase()} </span>
                            {m.measurements?.[f.key]}
                          </span>
                        ))}
                        {!MEASUREMENT_FIELDS.some((f) => m.measurements?.[f.key]) && (
                          <span className="text-neutral-400">No details yet</span>
                        )}
                        <button
                          onClick={() => startEditing(slug, m)}
                          className="text-[12px] text-neutral-400 hover:text-neutral-800 underline underline-offset-2"
                        >
                          Edit details
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      <span className="flex-1" />
                      {tab === "live" ? (
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                `Move ${m.full_name || slug} to Pending?\n\nThey come off the public site but keep their photos, and you can make them live again any time.`
                              )
                            )
                              setLive(slug, false);
                          }}
                          disabled={busy === slug}
                          className="text-[12px] px-2.5 py-1 rounded-md text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition-colors disabled:opacity-50"
                        >
                          {busy === slug ? "moving…" : "Move to Pending"}
                        </button>
                      ) : (
                        <button
                          onClick={() => setLive(slug, true)}
                          disabled={m.photos.length === 0 || busy === slug}
                          title={m.photos.length === 0 ? "add at least one photo first" : undefined}
                          className="text-[12px] px-2.5 py-1 rounded-md bg-neutral-900 text-white hover:bg-neutral-700 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          {busy === slug ? "making live…" : "Make live"}
                        </button>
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
                        <div
                          key={file}
                          draggable
                          onDragStart={() => (dragPhoto.current = { slug, file })}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => dropPhoto(slug, file)}
                          className="relative group/photo"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={urls[`models/${slug}/${file}`]}
                            alt=""
                            className={`w-[72px] h-[100px] object-cover rounded-[4px] bg-neutral-100 cursor-move ${
                              pi === 0 ? "ring-2 ring-neutral-800 ring-offset-1" : ""
                            } ${busy === `${slug}/${file}` ? "opacity-40" : ""}`}
                          />
                          {pi === 0 && (
                            <span className="absolute bottom-1 left-1 bg-neutral-900/80 text-white text-[9px] px-1.5 py-0.5 rounded">
                              board
                            </span>
                          )}
                          <div className="absolute top-1 left-1 flex gap-0.5 opacity-100 sm:opacity-0 sm:group-hover/photo:opacity-100 transition-opacity">
                            <button
                              onClick={() => movePhoto(slug, file, -1)}
                              disabled={pi === 0}
                              aria-label="move photo earlier"
                              className="w-6 h-6 rounded bg-neutral-900/70 text-white text-[11px] leading-none flex items-center justify-center hover:bg-neutral-900 disabled:opacity-20"
                            >
                              ‹
                            </button>
                            <button
                              onClick={() => movePhoto(slug, file, 1)}
                              disabled={pi === m.photos.length - 1}
                              aria-label="move photo later"
                              className="w-6 h-6 rounded bg-neutral-900/70 text-white text-[11px] leading-none flex items-center justify-center hover:bg-neutral-900 disabled:opacity-20"
                            >
                              ›
                            </button>
                          </div>
                          <div className="absolute top-1 right-1 flex gap-0.5 opacity-100 sm:opacity-0 sm:group-hover/photo:opacity-100 transition-opacity">
                            {pi !== 0 && (
                              <button
                                onClick={() => makeFirst(slug, file)}
                                title="use as board photo"
                                className="w-6 h-6 rounded bg-neutral-900/70 text-white text-[11px] leading-none flex items-center justify-center hover:bg-neutral-900"
                              >
                                ★
                              </button>
                            )}
                            <button
                              onClick={() => removePhoto(slug, file)}
                              title="remove photo"
                              className="w-6 h-6 rounded bg-neutral-900/70 text-white text-[11px] leading-none flex items-center justify-center hover:bg-red-600"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}

                      {pendingPhotos
                        .filter((up) => up.slug === slug)
                        .map((up) => (
                          <div key={up.id} className="relative">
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
                                  onClick={() => retryPending(up.id)}
                                  title={`${up.file.name} did not upload. Tap to try again.`}
                                  className="text-[10px] text-red-600 bg-white/90 px-1.5 py-0.5 rounded hover:bg-white"
                                >
                                  try again
                                </button>
                              ) : (
                                <span className="w-5 h-5 rounded-full border-2 border-neutral-300 border-t-neutral-700 animate-spin" />
                              )}
                            </div>
                            {up.failed && (
                              <button
                                onClick={() => discardPending(up.id)}
                                title="Discard this photo"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-neutral-200 text-neutral-400 text-[11px] leading-none hover:text-neutral-800 hover:border-neutral-400"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}

                      <label className="w-[72px] h-[100px] rounded-[4px] border border-dashed border-neutral-200 flex items-center justify-center text-[18px] text-neutral-300 cursor-pointer hover:border-neutral-400 hover:text-neutral-600 transition-colors">
                        +
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            upload(slug, e.target.files);
                            e.target.value = "";   // so the same file can be picked again
                          }}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
