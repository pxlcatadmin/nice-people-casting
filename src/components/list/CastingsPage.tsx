"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/UIProvider";
import { CastingCard } from "./CastingCard";
import { LoginForm } from "./LoginForm";
import { EditCastingModal, NewCastingModal, emptyDraft, type CastingDraft } from "./CastingFormModal";
import { publicLink, submissionCount, type ListJob, type SortKey } from "./types";

type Job = ListJob;

/**
 * What the page is showing. Only a 401 from the server ever shows the sign-in.
 * "checking": the server didn't see the admin cookie. It is SameSite=Strict, so it
 * isn't sent when you arrive from a link in an email or Slack, but this page's own
 * requests do carry it. One quick check decides between the list and the sign-in.
 */
type Phase = "checking" | "signed-out" | "loading" | "error" | "ready";

/*
 * The last list we loaded. Coming back from a casting (client navigation) shows
 * it straight away while a fresh copy loads, instead of a blank page.
 */
let cachedJobs: Job[] | null = null;

class SignedOutError extends Error {}

function fetchJobList(): Promise<Job[]> {
  return fetch("/api/admin/jobs?stats=1", { cache: "no-store" }).then((res) => {
    if (res.status === 401) throw new SignedOutError();
    if (!res.ok) throw new Error(`GET /api/admin/jobs ${res.status}`);
    return res.json();
  });
}

/** Copies text, falling back to the old way for browsers that block the clipboard API. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/**
 * The castings list (/admin). `signedIn` comes from the server, which checked the
 * admin cookie, so a signed-in admin never sees the password form flash up.
 * `next` is where to go after signing in (already checked to be an /admin/ page).
 */
export function CastingsPage({ signedIn, next }: { signedIn: boolean; next: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>(() => (!signedIn ? "checking" : cachedJobs ? "ready" : "loading"));
  const [jobs, setJobs] = useState<Job[]>(() => (signedIn && cachedJobs) || []);
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState<CastingDraft>(emptyDraft);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<Job | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  /** Load (or reload) the list. Keeps showing the current list if a reload fails. */
  const fetchJobs = useCallback(() => {
    return fetchJobList()
      .then((data) => {
        cachedJobs = data;
        setJobs(data);
        setPhase("ready");
      })
      .catch((err) => {
        if (err instanceof SignedOutError) {
          cachedJobs = null;
          setPhase("signed-out");
          return;
        }
        console.warn("Couldn't load castings:", err);
        setPhase((p) => (p === "ready" ? p : "error"));
      });
  }, []);

  useEffect(() => {
    if (signedIn || !next) {
      fetchJobs();
      return;
    }
    // Not seen as signed in, with somewhere to go afterwards: if the cookie turns
    // out to be fine, go straight there.
    fetchJobList()
      .then(() => router.replace(next))
      .catch((err) => {
        if (!(err instanceof SignedOutError)) console.warn("Couldn't check sign-in:", err);
        setPhase(err instanceof SignedOutError ? "signed-out" : "error");
      });
  }, [signedIn, next, router, fetchJobs]);

  const openNew = useCallback(() => setNewOpen(true), []);

  const retry = () => {
    setPhase("loading");
    fetchJobs();
  };

  const handleSignedIn = () => {
    if (next) {
      router.replace(next);
      return;
    }
    setPhase("loading");
    fetchJobs();
  };

  const signOut = () => {
    cachedJobs = null;
    setPhase("signed-out");
  };

  const deleteJob = async (id: string) => {
    const res = await fetch("/api/admin/jobs", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });

    if (res.ok) {
      setDeleteConfirm(null);
      fetchJobs();
    }
  };

  /** Change jobs in the list (and the cache used when coming back). */
  const updateJobs = (fn: (prev: Job[]) => Job[]) => {
    setJobs((prev) => {
      const nextJobs = fn(prev);
      cachedJobs = nextJobs;
      return nextJobs;
    });
  };

  /**
   * Open/close or public/private: changes straight away, says so with an Undo,
   * and puts it back with a message if the save fails.
   */
  async function changeJob(job: Job, changes: Partial<Pick<Job, "status" | "visibility">>, message: string, undo?: () => void) {
    const before: Partial<Job> = {};
    for (const k of Object.keys(changes) as (keyof typeof changes)[]) before[k] = job[k];
    updateJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, ...changes } : j)));
    try {
      const res = await fetch("/api/admin/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id, ...changes }),
      });
      if (res.status === 401) return signOut();
      if (!res.ok) throw new Error(`PATCH ${res.status}`);
      toast(message, undo ? { action: { label: "Undo", onClick: undo } } : undefined);
    } catch (err) {
      console.warn("Couldn't update casting:", err);
      updateJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, ...before } : j)));
      toast(`Couldn't update “${job.title}”. Try again.`, { tone: "error" });
    }
  }

  function setStatus(job: Job, status: "open" | "closed") {
    const back = job.status === "closed" ? "closed" : "open";
    if (status === back) return;
    const isReg = job.type === "registration";
    changeJob(
      job,
      { status },
      status === "closed"
        ? `Closed “${job.title}”. ${isReg ? "It can't be signed now." : "It's not taking applications."}`
        : `Opened “${job.title}”. ${isReg ? "It can be signed now." : "It's taking applications."}`,
      () => changeJob({ ...job, status }, { status: back }, back === "open" ? `Reopened “${job.title}”.` : `Closed “${job.title}” again.`),
    );
  }

  function setVisibility(job: Job, visibility: "public" | "private") {
    const back = job.visibility === "private" ? "private" : "public";
    if (visibility === back) return;
    changeJob(
      job,
      { visibility },
      visibility === "private" ? `“${job.title}” is private. It's off the public castings page.` : `“${job.title}” is public. It's on the castings page.`,
      () => changeJob({ ...job, visibility }, { visibility: back }, `“${job.title}” is ${back} again.`),
    );
  }

  async function copyLink(job: Job, from: "button" | "menu") {
    const ok = await copyText(publicLink(job));
    if (!ok) {
      setLinkFor(job);
      return;
    }
    if (from === "button") {
      setCopiedId(job.id);
      setTimeout(() => setCopiedId((id) => (id === job.id ? null : id)), 2000);
    } else {
      toast("Link copied");
    }
  }

  function onCreated() {
    setNewOpen(false);
    setDraft(emptyDraft());
    fetchJobs();
  }

  const sortedJobs = [...jobs].sort((a, b) => {
    switch (sortBy) {
      case "oldest":
        return Date.parse(a.created_at) - Date.parse(b.created_at);
      case "title":
        return a.title.localeCompare(b.title, "en-AU", { sensitivity: "base" });
      case "submissions":
        return submissionCount(b) - submissionCount(a);
      default:
        return Date.parse(b.created_at) - Date.parse(a.created_at);
    }
  });

  if (phase === "signed-out") {
    return <LoginForm onSignedIn={handleSignedIn} />;
  }
  if (phase === "checking") {
    // Same spot as the sign-in's logo, so nothing jumps whichever screen follows.
    return (
      <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 pb-[10vh]">
        <p role="status" className="sr-only">
          Checking you&apos;re signed in…
        </p>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <AdminHeader
        current="/admin"
        actions={
          <button type="button" onClick={openNew} className="btn btn-primary btn-sm max-sm:hidden">
            + New casting
          </button>
        }
      />

      <main id="main" className="mx-auto max-w-5xl px-5 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="text-2xl font-semibold">Castings</h1>
          {/* On phones the header has no room for it, so it sits next to the title. */}
          <button type="button" onClick={openNew} className="btn btn-primary btn-sm sm:hidden">
            + New casting
          </button>
          {phase === "ready" && jobs.length > 1 && (
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort castings"
              className="field field-sm w-full sm:w-auto"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">A–Z</option>
              <option value="submissions">Most submissions</option>
            </select>
          )}
        </div>

        <NewCastingModal
          open={newOpen}
          draft={draft}
          onDraftChange={setDraft}
          onClose={() => setNewOpen(false)}
          onSignedOut={signOut}
          onCreated={onCreated}
        />

        {editingJob && (
          <EditCastingModal
            key={editingJob.id}
            job={editingJob}
            onClose={() => setEditingJob(null)}
            onSignedOut={signOut}
            onSaved={() => {
              setEditingJob(null);
              fetchJobs();
            }}
          />
        )}

        {/* Delete Confirmation Modal */}
        {deleteConfirm && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-6">
            <div className="bg-white rounded-2xl p-6 w-full max-w-sm space-y-4">
              <h2 className="text-lg font-semibold">Delete callout?</h2>
              <p className="text-sm text-gray-500">
                This will permanently delete the callout and all its submissions. This can&apos;t be undone.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setDeleteConfirm(null)}
                  className="px-6 py-2.5 rounded-full border border-nice-border text-sm font-medium hover:border-gray-400 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => deleteJob(deleteConfirm)}
                  className="flex-1 py-2.5 rounded-full bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {linkFor && <LinkModal job={linkFor} onClose={() => setLinkFor(null)} />}

        {phase === "loading" ? (
          <ListSkeleton />
        ) : phase === "error" ? (
          <ErrorState title="Couldn't load castings." message="Check your connection and try again." onRetry={retry} className="card" />
        ) : jobs.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-lg mb-2">No callouts yet</p>
            <p className="text-sm">Create your first casting callout to start receiving submissions.</p>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {sortedJobs.map((job) => (
                <CastingCard
                  key={job.id}
                  job={job}
                  copied={copiedId === job.id}
                  onCopy={(from) => copyLink(job, from)}
                  onSetStatus={(status) => setStatus(job, status)}
                  onSetVisibility={(visibility) => setVisibility(job, visibility)}
                  onEdit={() => setEditingJob(job)}
                  onDelete={() => setDeleteConfirm(job.id)}
                />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/** Shown when the browser won't let us copy: the link, selected, ready to copy by hand. */
function LinkModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const link = publicLink(job);
  return (
    <Modal
      open
      onClose={onClose}
      title="Copy the link"
      description="Your browser didn't let us copy it. Select it below and copy it yourself."
      size="sm"
      footer={
        <>
          <a href={`/${job.slug}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            Open page
          </a>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <input
        readOnly
        value={link}
        data-autofocus=""
        onFocus={(e) => e.currentTarget.select()}
        aria-label={`Link to ${job.title}`}
        className="field"
      />
    </Modal>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      <p role="status" className="sr-only">
        Loading castings…
      </p>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="card p-4 sm:p-5">
          <Skeleton className="h-5 w-1/2 max-w-72" />
          <Skeleton className="mt-2.5 h-4 w-3/4 max-w-96" />
          <Skeleton className="mt-4 h-4 w-28" />
        </div>
      ))}
    </div>
  );
}
