"use client";

import { useState, useEffect, useCallback, useRef } from "react";

/**
 * Website — the board exactly as it appears on nicepeople.au.
 *
 * Drag a model to move them up or down the board. Drag a photo to reorder
 * their profile. The first photo is the one that shows on the board page.
 * Nothing here touches the live site until Publish is pressed.
 */

interface Model {
  name: string;
  full_name: string;
  photos: string[];
  last_check_in?: string;
  last_test_shoot?: string;
}

/** How long before someone counts as neglected. Change these two numbers only. */
const CHECK_IN_DAYS = 30;
const TEST_SHOOT_DAYS = 120;

const today = () => new Date().toISOString().slice(0, 10);
const daysSince = (d?: string) =>
  d ? Math.floor((Date.now() - new Date(d + "T00:00:00").getTime()) / 86400000) : null;

/** "12d" / "3mo" / "never" — short enough to sit in a list without shouting. */
function ago(d?: string) {
  const n = daysSince(d);
  if (n === null) return "never";
  if (n === 0) return "today";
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
function needsTestShoot(m: Model) {
  return (daysSince(m.last_test_shoot) ?? Infinity) > TEST_SHOOT_DAYS;
}
function goneQuiet(m: Model) {
  const n = daysSince(m.last_check_in);
  return n !== null && n > CHECK_IN_DAYS;   // never logged is not "quiet"
}

function statusPills(m: Model) {
  const chip = (key: string, text: string, warn: boolean) => (
    <span
      key={key}
      className={`text-[11px] px-1.5 py-0.5 rounded whitespace-nowrap ${
        warn ? "bg-amber-100 text-amber-700" : "text-gray-400"
      }`}
    >
      {text}
    </span>
  );
  return (
    <>
      {m.last_check_in
        ? chip("spoke", `spoke ${ago(m.last_check_in)}`, goneQuiet(m))
        : null}
      {chip(
        "shot",
        m.last_test_shoot ? `shot ${ago(m.last_test_shoot)}` : "no test shoot",
        needsTestShoot(m)
      )}
    </>
  );
}

export default function WebsitePage() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [dirtyLocal, setDirtyLocal] = useState(false);
  const [publishState, setPublishState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [publishMsg, setPublishMsg] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [tab, setTab] = useState<"live" | "waiting">("live");
  const [newSignings, setNewSignings] = useState<NewSigning[]>([]);
  const [error, setError] = useState("");
  const dragModel = useRef<string | null>(null);
  const dragPhoto = useRef<{ slug: string; file: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/website");
    if (!res.ok) return;
    const data = await res.json();
    setManifest(data.manifest);
    setUrls(data.urls || {});
    setNewSignings(data.newSignings || []);
    setAuthed(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  // clicking anywhere outside the open profile closes it, as does Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest(`[data-model="${open}"]`)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handleLogin = async () => {
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) load();
    else setAuthError("Wrong password.");
  };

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
    const ok = await patch({ slug, live });
    if (ok) load();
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
    const ok = await patch({ dismiss: n.name });
    if (ok) load();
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

  const stamp = async (slug: string, field: "last_check_in" | "last_test_shoot") => {
    if (!manifest) return;
    const models = { ...manifest.models, [slug]: { ...manifest.models[slug], [field]: today() } };
    setManifest({ ...manifest, models });
    await patch({ slug, [field]: today() });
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

  const removePhoto = async (slug: string, file: string) => {
    const who = manifest?.models[slug]?.full_name || slug;
    if (!confirm(`Delete this photo of ${who}?\n\nIt will be gone for good.`)) return;
    setError("");
    setBusy(`${slug}/${file}`);
    try {
      const res = await fetch(`/api/admin/website?slug=${slug}&file=${encodeURIComponent(file)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "That photo could not be removed.");
      } else {
        setDirtyLocal(true);
      }
    } catch {
      setError("That photo could not be removed. Check your connection.");
    }
    setBusy("");
    load();
  };

  const upload = async (slug: string, files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    setBusy(slug);
    const fd = new FormData();
    fd.append("slug", slug);
    Array.from(files).forEach((f) => fd.append("files", f));
    try {
      const res = await fetch("/api/admin/website", { method: "POST", body: fd });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Those photos did not upload. Please try again.");
      } else {
        setDirtyLocal(true);
      }
    } catch {
      setError("Those photos did not upload. Check your connection and try again.");
    }
    setBusy("");
    load();
  };

  const publish = async () => {
    setPublishState("running");
    setPublishMsg("Rebuilding the site…");
    const res = await fetch("/api/admin/website/publish", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setPublishState("done");
      setPublishMsg(data.message || "Published. The site updates in about a minute.");
      setDirtyLocal(false);
    } else {
      setPublishState("error");
      setPublishMsg(data.error || "Could not publish. Please try again.");
    }
  };

  if (!authed) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-white">
        <div className="w-full max-w-sm space-y-4">
          <h1 className="text-lg font-medium mb-6">Website</h1>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLogin()}
            placeholder="Admin password"
            className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400"
          />
          {authError && <p className="text-red-500 text-sm">{authError}</p>}
          <button
            onClick={handleLogin}
            className="w-full py-3 rounded-full bg-nice-black text-white text-sm font-medium hover:bg-black transition-colors"
          >
            Enter
          </button>
        </div>
      </div>
    );
  }

  if (!manifest) return <div className="min-h-screen bg-white p-8 text-sm text-gray-500">Loading…</div>;

  // a reload must not lose the fact that the live site is behind
  const dirty = dirtyLocal || manifest.version !== (manifest.published_version ?? -1);
  const totalPhotos = manifest.board.reduce((n, s) => n + (manifest.models[s]?.photos.length || 0), 0);

  const isOverdue = (m?: Model) => !!m && (needsTestShoot(m) || goneQuiet(m));
  const overdue = [...manifest.board, ...(manifest.waiting || [])].filter((s) =>
    isOverdue(manifest.models[s])
  );
  // longest-neglected first, so the list itself does the remembering
  const waiting = manifest.waiting || [];
  const source = tab === "live" ? manifest.board : waiting;
  const shown = onlyOverdue
    ? [...overdue].sort(
        (a, b) =>
          (daysSince(manifest.models[b].last_check_in) ?? 9999) -
          (daysSince(manifest.models[a].last_check_in) ?? 9999)
      ).filter((s) => source.includes(s))
    : source;

  return (
    <div className="min-h-screen bg-white">
      <div className="border-b border-nice-border sticky top-0 bg-white z-20">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-baseline gap-3">
              <h1 className="text-base font-medium">Website</h1>
              <a href="/admin" className="text-xs text-gray-400 hover:text-black underline underline-offset-4">
                castings
              </a>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {manifest.board.length} on the board · {totalPhotos} photos
              {dirty && <span className="text-amber-600"> · unpublished changes</span>}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {publishMsg && (
              <span
                className={`text-xs ${
                  publishState === "error" ? "text-red-500" : publishState === "done" ? "text-green-600" : "text-gray-500"
                }`}
              >
                {publishMsg}
              </span>
            )}
            <button
              onClick={publish}
              disabled={publishState === "running"}
              className={`px-5 py-2.5 rounded-full text-sm font-medium transition-colors ${
                dirty ? "bg-nice-black text-white hover:bg-black" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
              } disabled:opacity-50`}
            >
              {publishState === "running" ? "Publishing…" : "Publish"}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-6">
        <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => { setTab("live"); setOpen(null); }}
            className={`px-4 py-2 rounded-full text-sm transition-colors ${
              tab === "live" ? "bg-nice-black text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            On the site ({manifest.board.length})
          </button>
          <button
            onClick={() => { setTab("waiting"); setOpen(null); }}
            className={`px-4 py-2 rounded-full text-sm transition-colors ${
              tab === "waiting" ? "bg-nice-black text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            Not live yet ({waiting.length})
          </button>
        </div>

        {error && (
          <div className="mb-4 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button onClick={() => setError("")} className="text-red-400 hover:text-red-700">dismiss</button>
          </div>
        )}

        {newSignings.length > 0 && (
          <div className="mb-4 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200">
            <p className="text-sm text-amber-800 mb-1">
              {newSignings.length} {newSignings.length === 1 ? "person has" : "people have"} signed their
              agreement but {newSignings.length === 1 ? "is" : "are"} not set up here yet.
            </p>
            <p className="text-xs text-amber-700/70 mb-3">
              Adding them brings their photos and measurements across from what they filled in.
            </p>
            <div className="flex flex-wrap gap-2">
              {newSignings.map((n) => (
                <span
                  key={n.id}
                  className="inline-flex items-center rounded-full bg-white border border-amber-300 overflow-hidden"
                >
                  <button
                    onClick={() => addPerson(n)}
                    disabled={busy === n.id}
                    className="text-xs pl-3 pr-2 py-1.5 hover:bg-amber-100 transition-colors disabled:opacity-50"
                    title={`signed ${n.signed_on}`}
                  >
                    {busy === n.id ? "adding…" : `+ ${n.name}`}
                    <span className="text-amber-600 ml-1.5">
                      {n.days}d{n.photos > 0 ? ` · ${n.photos} photos` : " · no photos"}
                    </span>
                  </button>
                  <button
                    onClick={() => dismissSigning(n)}
                    aria-label={`stop showing ${n.name}`}
                    title="already on the site, or not going ahead"
                    className="text-amber-400 hover:text-amber-800 hover:bg-amber-100 px-2 py-1.5 border-l border-amber-200"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between mb-4 gap-4">
          <p className="text-xs text-gray-400">
            {tab === "live"
              ? "Use the arrows to change the order on the site. Tap a name to open their photos."
              : "These people are set up but not on the site. Tap a name to add photos."}
          </p>
          <button
            onClick={() => setOnlyOverdue(!onlyOverdue)}
            className={`text-xs px-3 py-1.5 rounded-full border whitespace-nowrap transition-colors ${
              onlyOverdue
                ? "bg-nice-black text-white border-nice-black"
                : overdue.length
                ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
                : "border-nice-border text-gray-400"
            }`}
          >
            {onlyOverdue ? "show everyone" : `needs a test shoot or a call (${overdue.length})`}
          </button>
        </div>

        <div className="border border-nice-border rounded-lg overflow-hidden">
          {shown.map((slug, i) => {
            const m = manifest.models[slug];
            if (!m) return null;
            const first = m.photos[0];
            const isOpen = open === slug;
            return (
              <div key={slug} data-model={slug} className={i > 0 ? "border-t border-nice-border" : ""}>
                <div
                  draggable={tab === "live"}
                  onDragStart={() => (dragModel.current = slug)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropModel(slug)}
                  onClick={() => setOpen(isOpen ? null : slug)}
                  className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer select-none"
                >
                  <span className="text-xs text-gray-400 w-6 shrink-0 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  {first && urls[`models/${slug}/${first}`] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={urls[`models/${slug}/${first}`]}
                      alt=""
                      className="w-9 h-12 shrink-0 object-cover rounded bg-gray-100"
                    />
                  ) : (
                    <div className="w-9 h-12 shrink-0 rounded bg-gray-100" />
                  )}
                  <div className="flex-1 min-w-0 overflow-hidden">
                    <p className="text-sm truncate">{slug}</p>
                    <p className="text-xs text-gray-400 truncate">{m.full_name}</p>
                    {/* on a narrow screen the status sits under the name instead of squashing it */}
                    <div className="flex flex-wrap gap-1 mt-1 sm:hidden">{statusPills(m)}</div>
                  </div>
                  {tab === "live" && !onlyOverdue && (
                    <span className="flex flex-col shrink-0 mr-2 border border-nice-border rounded-md overflow-hidden bg-white">
                      <button
                        onClick={(e) => { e.stopPropagation(); move(slug, -1); }}
                        disabled={manifest.board.indexOf(slug) === 0}
                        aria-label="move up"
                        className="w-7 h-6 text-gray-400 hover:text-black disabled:opacity-20 leading-none"
                      >
                        ▲
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); move(slug, 1); }}
                        disabled={manifest.board.indexOf(slug) === manifest.board.length - 1}
                        aria-label="move down"
                        className="w-7 h-6 text-gray-400 hover:text-black disabled:opacity-20 leading-none"
                      >
                        ▼
                      </button>
                    </span>
                  )}
                  <span className="hidden sm:flex items-center gap-2 shrink-0">{statusPills(m)}</span>
                  <span className={`hidden sm:block text-xs w-20 shrink-0 text-right ${m.photos.length === 0 ? "text-amber-600" : "text-gray-400"}`}>
                    {m.photos.length === 0 ? "no photos" : `${m.photos.length} photos`}
                  </span>
                  <span className="text-xs text-gray-400 shrink-0 w-10 text-right">
                    {isOpen ? "close" : "open"}
                  </span>
                </div>

                {isOpen && (
                  <div className="px-3 pb-4 pt-1 bg-gray-50/60">
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <button
                        onClick={() => stamp(slug, "last_check_in")}
                        className="text-xs px-3 py-1.5 rounded-full border border-nice-border bg-white hover:bg-nice-black hover:text-white transition-colors"
                      >
                        checked in today
                      </button>
                      <button
                        onClick={() => stamp(slug, "last_test_shoot")}
                        className="text-xs px-3 py-1.5 rounded-full border border-nice-border bg-white hover:bg-nice-black hover:text-white transition-colors"
                      >
                        test shoot today
                      </button>
                      <span className="text-[11px] text-gray-400">
                        last spoke {m.last_check_in || "never"} · last test shoot {m.last_test_shoot || "never"}
                      </span>
                      <span className="flex-1" />
                      {tab === "live" ? (
                        <button
                          onClick={() => {
                            if (confirm(`Take ${m.full_name || slug} off the public site?\n\nTheir photos are kept, and you can put them back any time.`))
                              setLive(slug, false);
                          }}
                          className="text-xs px-3 py-1.5 rounded-full border border-nice-border bg-white hover:bg-gray-100 transition-colors"
                          title="keep their photos, just take them off the public site"
                        >
                          take off the site
                        </button>
                      ) : (
                        <button
                          onClick={() => setLive(slug, true)}
                          disabled={m.photos.length === 0}
                          className="text-xs px-3 py-1.5 rounded-full bg-nice-black text-white hover:bg-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          title={m.photos.length === 0 ? "add at least one photo first" : "put them on the public site"}
                        >
                          put on the site
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mb-2">
                      Use ‹ › to reorder, ★ to set the board photo, × to delete. The first photo is the one on the board page.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {m.photos.map((file, pi) => (
                        <div
                          key={file}
                          draggable
                          onDragStart={() => (dragPhoto.current = { slug, file })}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => dropPhoto(slug, file)}
                          className="relative group"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={urls[`models/${slug}/${file}`]}
                            alt=""
                            className={`w-20 h-28 object-cover rounded bg-gray-100 cursor-move ${
                              pi === 0 ? "ring-2 ring-nice-black" : ""
                            } ${busy === `${slug}/${file}` ? "opacity-40" : ""}`}
                          />
                          {pi === 0 && (
                            <span className="absolute top-1 left-1 bg-nice-black text-white text-[10px] px-1.5 py-0.5 rounded">
                              board
                            </span>
                          )}
                          <div className="absolute top-1 left-1 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => movePhoto(slug, file, -1)}
                              disabled={pi === 0}
                              aria-label="move photo earlier"
                              className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-black/70 text-white text-[12px] leading-none flex items-center justify-center hover:bg-black disabled:opacity-20"
                            >
                              ‹
                            </button>
                            <button
                              onClick={() => movePhoto(slug, file, 1)}
                              disabled={pi === m.photos.length - 1}
                              aria-label="move photo later"
                              className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-black/70 text-white text-[12px] leading-none flex items-center justify-center hover:bg-black disabled:opacity-20"
                            >
                              ›
                            </button>
                          </div>
                          <div className="absolute top-1 right-1 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                            {pi !== 0 && (
                              <button
                                onClick={() => makeFirst(slug, file)}
                                title="use as board photo"
                                className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-black/70 text-white text-[12px] leading-none flex items-center justify-center hover:bg-black"
                              >
                                ★
                              </button>
                            )}
                            <button
                              onClick={() => removePhoto(slug, file)}
                              title="remove photo"
                              className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-black/70 text-white text-[12px] leading-none flex items-center justify-center hover:bg-red-600"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}

                      <label className="w-20 h-28 rounded border border-dashed border-gray-300 flex items-center justify-center text-xs text-gray-400 cursor-pointer hover:border-gray-400 hover:text-gray-600">
                        {busy === slug ? "…" : "+ add"}
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => upload(slug, e.target.files)}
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
