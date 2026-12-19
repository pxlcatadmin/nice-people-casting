/**
 * What each casting's page has loaded and changed, kept for this tab, so opening
 * a casting again (Back, Forward, from the list) shows its applicants straight
 * away while a fresh copy loads, and the fresh copy then updates them in place.
 *
 * The page reads and changes its casting only through here (useSyncExternalStore),
 * so every change it makes (status, notes, photos, deletes), and every save that
 * finishes after you've left, keeps this copy right. A fresh copy from the server
 * never undoes a change made on the page while it was on its way: for anyone
 * changed since it was asked for (or still saving, or with typing not saved yet)
 * the page's own version stays.
 *
 * No React in here. Nothing is kept on the server.
 */
import type { Job, ShareLink, Submission } from "./model";

export type CastingData = {
  /** The casting itself: from the server, or the castings list's copy until that comes. */
  job: Job | null;
  submissions: Submission[];
  /** The applicants have come from the server at least once. */
  loaded: boolean;
  /** The server says this casting isn't there. */
  missing: boolean;
  /** How many applied, from the castings list, for the header until the applicants load. */
  listCount: number | null;
  /** Each note as the server has it (a note on screen can be typing not saved yet). */
  savedNotes: Record<string, string>;
  /** Note sends on their way, by person. */
  notesSending: Record<string, number>;
  shareLinks: ShareLink[];
  linksLoaded: boolean;
};

/** How a load went, for the page on screen. */
export type LoadResult = "ok" | "notfound" | "signedout" | "error";

type Fetched =
  | { kind: "ok"; job: Job; submissions: Submission[] }
  | { kind: "notfound" }
  | { kind: "signedout" }
  | { kind: "error"; job?: Job };

const EMPTY: CastingData = {
  job: null,
  submissions: [],
  loaded: false,
  missing: false,
  listCount: null,
  savedNotes: {},
  notesSending: {},
  shareLinks: [],
  linksLoaded: false,
};

/** A request already on its way is shared for this long; after that a new one is made. */
const SHARE_FOR = 10_000;
/** Opening a casting loaded this recently doesn't load it again. */
const FRESH_FOR = 1_500;
/** A casting the pointer rests on isn't fetched again within this. */
const PREFETCH_EVERY = 30_000;

// ---- The castings list's copy (CastingsPage keeps it for this tab) ----------

const LIST_KEY = "np_castings_jobs";
let listRaw: string | null = null;
let listParsed: unknown[] = [];

/** This casting as the castings list last had it, and that copy as text (to tell when the list has loaded since). */
function listCopy(jobId: string): { job: Job; count: number | null; text: string } | null {
  try {
    const raw = window.sessionStorage.getItem(LIST_KEY);
    if (raw !== listRaw) {
      listRaw = raw;
      const value: unknown = raw ? JSON.parse(raw) : [];
      listParsed = Array.isArray(value) ? value : [];
    }
  } catch {
    listRaw = null;
    listParsed = [];
  }
  const found = listParsed.find(
    (j): j is Job & { submissions?: { count?: unknown }[] } =>
      !!j && typeof j === "object" && (j as { id?: unknown }).id === jobId
  );
  if (!found || typeof found.title !== "string" || typeof found.status !== "string") return null;
  const count = found.submissions?.[0]?.count;
  return { job: found, count: typeof count === "number" ? count : null, text: JSON.stringify(found) };
}

// ---- Loading -----------------------------------------------------------------

/** Every casting comes in one list; castings asked for at the same moment share it. */
let jobsRequest: Promise<{ status: number; jobs: Job[] | null }> | null = null;
function fetchJobs() {
  if (!jobsRequest) {
    jobsRequest = fetch("/api/admin/jobs")
      .then(async (res) => ({ status: res.status, jobs: res.ok ? ((await res.json()) as Job[]) : null }))
      .finally(() => {
        jobsRequest = null;
      });
  }
  return jobsRequest;
}

async function fetchCasting(jobId: string): Promise<Fetched> {
  try {
    const [jobs, subsRes] = await Promise.all([
      fetchJobs(),
      fetch(`/api/admin/submissions?job_id=${encodeURIComponent(jobId)}`),
    ]);
    if (jobs.status === 401 || subsRes.status === 401) return { kind: "signedout" };
    if (!jobs.jobs) return { kind: "error" };
    const job = jobs.jobs.find((j) => j.id === jobId);
    // Only when the list loaded and this id isn't in it, so a mistyped or deleted
    // casting never looks like one nobody applied to.
    if (!job) return { kind: "notfound" };
    if (!subsRes.ok) return { kind: "error", job };
    return { kind: "ok", job, submissions: (await subsRes.json()) as Submission[] };
  } catch {
    return { kind: "error" };
  }
}

// ---- One casting -----------------------------------------------------------------

export class CastingStore {
  readonly jobId: string;
  private data: CastingData = EMPTY;
  private listeners = new Set<() => void>();
  private beforeFresh = new Set<() => void>();

  /**
   * Changes made on the page: a counter, and for each person ("job" for the
   * casting itself) the count when last changed and how many saves are on their way.
   */
  private seq = 0;
  private touched = new Map<string, number>();
  private saving = new Map<string, number>();
  /** Notes with typing the server doesn't have yet. */
  readonly unsavedNotes = new Set<string>();
  /** The newest status change and note send for each person: only its answer counts. */
  readonly statusSeq = new Map<string, number>();
  readonly notesSeq = new Map<string, number>();

  private request: { promise: Promise<LoadResult>; id: number; list: string | null; at: number; since: number } | null =
    null;
  private requests = 0;
  private applied = 0;
  /** The change counter when the applicants shown were asked for. */
  private appliedSince = 0;
  /** The castings list's copy of this casting when the applicants here were asked for. */
  private dataList: string | null = null;
  private fetchedAt = 0;

  private linksRequest: { promise: Promise<"ok" | "error" | "stale">; at: number } | null = null;
  private linksSeq = 0;
  private linksAt = 0;

  constructor(jobId: string) {
    this.jobId = jobId;
  }

  get = () => this.data;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Called just before a fresh copy replaces the applicants (the page keeps its place in Grid and Table). */
  onBeforeFresh(fn: () => void) {
    this.beforeFresh.add(fn);
    return () => {
      this.beforeFresh.delete(fn);
    };
  }

  private set(patch: Partial<CastingData>) {
    this.data = { ...this.data, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  setJob = (update: Job | null | ((prev: Job | null) => Job | null)) =>
    this.set({ job: typeof update === "function" ? update(this.data.job) : update });
  setSubmissions = (update: Submission[] | ((prev: Submission[]) => Submission[])) =>
    this.set({ submissions: typeof update === "function" ? update(this.data.submissions) : update });
  setSavedNotes = (update: (prev: Record<string, string>) => Record<string, string>) =>
    this.set({ savedNotes: update(this.data.savedNotes) });
  setNotesSending = (update: (prev: Record<string, number>) => Record<string, number>) =>
    this.set({ notesSending: update(this.data.notesSending) });

  /**
   * A change to these people (or "job") starts. Until it's done, and for any
   * copy asked for before it finished, the page's version of them stays.
   * Call the function it returns once the save has answered.
   */
  edit(ids: string[]) {
    const mark = () => {
      const n = ++this.seq;
      ids.forEach((id) => this.touched.set(id, n));
    };
    mark();
    ids.forEach((id) => this.saving.set(id, (this.saving.get(id) ?? 0) + 1));
    let done = false;
    return () => {
      if (done) return;
      done = true;
      mark();
      ids.forEach((id) => {
        const left = (this.saving.get(id) ?? 1) - 1;
        if (left > 0) this.saving.set(id, left);
        else this.saving.delete(id);
      });
    };
  }

  private keepsOwn(id: string, since: number) {
    return (this.touched.get(id) ?? 0) > since || (this.saving.get(id) ?? 0) > 0 || this.unsavedNotes.has(id);
  }

  /** Nothing on screen uses it and nothing is saving or loading: safe to forget. */
  idle() {
    return this.listeners.size === 0 && this.saving.size === 0 && this.unsavedNotes.size === 0 && !this.request;
  }

  /**
   * Opening the page: the castings list's copy of this casting, when it's newer
   * than what's here (the list has loaded since) or there's nothing here yet.
   */
  showListCopy() {
    const list = listCopy(this.jobId);
    if (!list) {
      // The list had this casting when these applicants loaded, and its copy no
      // longer does (deleted from the list): show loading, not the deleted casting,
      // while the fresh copy checks.
      if (this.data.loaded && this.dataList !== null && listRaw !== null) {
        this.dataList = null;
        this.set({ job: null, submissions: [], loaded: false, listCount: null });
      }
      return;
    }
    if (this.data.job && this.data.loaded && list.text === this.dataList) return;
    // Opened or closed here since: the list may not know yet.
    const own = this.data.job && this.keepsOwn("job", this.appliedSince) ? this.data.job.status : null;
    this.set({ job: own ? { ...list.job, status: own } : list.job, listCount: list.count });
  }

  /** Loaded a moment ago, and the castings list hasn't changed since: no need to load it again. */
  fresh() {
    return (
      this.data.loaded &&
      Date.now() - this.fetchedAt < FRESH_FOR &&
      (listCopy(this.jobId)?.text ?? null) === this.dataList
    );
  }

  /**
   * Loads the casting and its applicants. A load already on its way (from the
   * list, a moment ago) is shared, unless anything changed since it was asked
   * for (here, or in the castings list).
   */
  refresh(): Promise<LoadResult> {
    const list = listCopy(this.jobId)?.text ?? null;
    const now = Date.now();
    const r = this.request;
    if (r && r.list === list && r.since === this.seq && now - r.at < SHARE_FOR) return r.promise;
    const id = ++this.requests;
    const since = this.seq;
    const promise = fetchCasting(this.jobId).then((result) => {
      if (this.request?.id === id) this.request = null;
      this.apply(result, since, list, id);
      return result.kind;
    });
    this.request = { promise, id, list, at: now, since };
    return promise;
  }

  private apply(result: Fetched, since: number, list: string | null, id: number) {
    // A newer load has already landed.
    if (id < this.applied) return;
    if (result.kind === "signedout") return;
    if (result.kind === "notfound") {
      this.applied = id;
      this.set({ missing: true });
      return;
    }
    const d = this.data;
    const job = result.job
      ? d.job && this.keepsOwn("job", since)
        ? { ...result.job, status: d.job.status }
        : result.job
      : d.job;
    if (result.kind === "error") {
      if (job !== d.job) this.set({ job });
      return;
    }
    this.applied = id;
    this.beforeFresh.forEach((fn) => fn());
    const own = new Map(d.submissions.map((s) => [s.id, s]));
    // In the server's order. Someone deleted here stays deleted.
    const submissions = result.submissions.flatMap((s) => {
      if (!this.keepsOwn(s.id, since)) return [s];
      const mine = own.get(s.id);
      return mine ? [mine] : [];
    });
    const savedNotes: Record<string, string> = {};
    for (const s of result.submissions) {
      savedNotes[s.id] = this.keepsOwn(s.id, since) && s.id in d.savedNotes ? d.savedNotes[s.id] : s.admin_notes ?? "";
    }
    this.dataList = list;
    this.appliedSince = since;
    this.fetchedAt = Date.now();
    this.set({ job, submissions, savedNotes, loaded: true, missing: false });
  }

  /**
   * Loads the client links. `share`: one already on its way is used instead
   * (opening the page); after a link was added or changed, always a new one.
   * "stale" when a newer load has started since.
   */
  loadLinks({ share = false } = {}): Promise<"ok" | "error" | "stale"> {
    if (share && this.linksRequest && Date.now() - this.linksRequest.at < SHARE_FOR) return this.linksRequest.promise;
    const id = ++this.linksSeq;
    const promise = fetch(`/api/admin/share-links?job_id=${encodeURIComponent(this.jobId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const links = (await res.json()) as ShareLink[];
        if (id !== this.linksSeq) return "stale" as const;
        this.linksAt = Date.now();
        this.set({ shareLinks: links, linksLoaded: true });
        return "ok" as const;
      })
      .catch(() => (id === this.linksSeq ? ("error" as const) : ("stale" as const)))
      .finally(() => {
        if (this.linksRequest?.promise === promise) this.linksRequest = null;
      });
    this.linksRequest = { promise, at: Date.now() };
    return promise;
  }

  /** The pointer rests on this casting in the list: start loading it, unless that's just been done. */
  prefetch() {
    const now = Date.now();
    if (!this.request && !(this.data.loaded && now - this.fetchedAt < PREFETCH_EVERY)) void this.refresh();
    if (!this.linksRequest && !(this.data.linksLoaded && now - this.linksAt < PREFETCH_EVERY)) void this.loadLinks();
  }
}

// ---- Every casting opened in this tab -----------------------------------------------

const stores = new Map<string, CastingStore>();
/** The castings kept, most recently opened last. */
const KEEP = 12;

/** This casting's store. On the server a throwaway one, so nothing is shared between visitors. */
export function castingStore(jobId: string): CastingStore {
  if (typeof window === "undefined") return new CastingStore(jobId);
  let store = stores.get(jobId);
  if (store) {
    stores.delete(jobId);
    stores.set(jobId, store);
    return store;
  }
  store = new CastingStore(jobId);
  stores.set(jobId, store);
  for (const [id, old] of stores) {
    if (stores.size <= KEEP) break;
    if (old !== store && old.idle()) stores.delete(id);
  }
  return store;
}

/** Starts loading a casting the pointer rests on (or a finger touches) in the castings list. */
export function prefetchCasting(jobId: string) {
  castingStore(jobId).prefetch();
}
