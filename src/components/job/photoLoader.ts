/**
 * Slideshow photos, fetched and decoded before they're needed, so the next face
 * is ready the moment you get to it. One cache for the tab: the viewer asks
 * whether a photo is ready (then it swaps straight to it) or waits for it, and
 * the page fetches the people around the one on screen.
 *
 * Photos are the full-size uploads (there are no smaller copies), so the page
 * keeps this small: the first photo of a few people around you, and the rest of
 * a person's photos once you're on them. Anything still downloading that the
 * page no longer wants (people you skimmed past) is dropped.
 */

type Priority = "high" | "low" | "auto";
type Entry = {
  img: HTMLImageElement;
  state: "loading" | "ready";
  done: Promise<boolean>;
  settle: (ok: boolean) => void;
};

const entries = new Map<string, Entry>();
/** Ready photos kept hold of (so the browser keeps them in memory), newest last. */
const KEEP = 12;

/** Downloaded and decoded: an <img> with this src paints at once. */
export function photoReady(url: string | undefined): boolean {
  return !!url && entries.get(url)?.state === "ready";
}

/**
 * Starts fetching and decoding a photo (once; later calls share it). Resolves
 * true when it's ready to paint, false if it failed or was dropped.
 */
export function loadPhoto(url: string, priority: Priority = "auto"): Promise<boolean> {
  const existing = entries.get(url);
  if (existing) {
    entries.delete(url);
    entries.set(url, existing);
    return existing.done;
  }
  const img = new Image();
  img.decoding = "async";
  img.fetchPriority = priority;
  let settle: (ok: boolean) => void = () => {};
  const done = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  const entry: Entry = { img, state: "loading", done, settle };
  img.onload = () => {
    // Decoded off the main thread, so swapping to it later doesn't stall a frame.
    img
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (entries.get(url) !== entry) return;
        entry.state = "ready";
        settle(true);
        trim();
      });
  };
  img.onerror = () => {
    if (entries.get(url) === entry) entries.delete(url);
    settle(false);
  };
  entries.set(url, entry);
  img.src = url;
  return done;
}

/** Drops every photo still downloading that isn't in `wanted`. Ready ones stay. */
export function dropPhotosExcept(wanted: Set<string>) {
  for (const [url, entry] of [...entries]) {
    if (entry.state !== "loading" || wanted.has(url)) continue;
    entries.delete(url);
    entry.img.onload = null;
    entry.img.onerror = null;
    // An empty src stops the download.
    entry.img.removeAttribute("src");
    entry.settle(false);
  }
}

function trim() {
  let ready = 0;
  for (const entry of entries.values()) if (entry.state === "ready") ready += 1;
  for (const [url, entry] of entries) {
    if (ready <= KEEP) break;
    if (entry.state !== "ready") continue;
    entries.delete(url);
    ready -= 1;
  }
}
