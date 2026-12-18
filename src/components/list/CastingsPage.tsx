"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { CastingCard } from "./CastingCard";
import { LoginForm } from "./LoginForm";
import { DEFAULT_ASSET_CONFIG, mergeConfig, type AssetConfig, type FieldConfig } from "./assetConfig";
import { PUBLIC_ORIGIN, type ListJob, type SortKey } from "./types";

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
  return fetch("/api/admin/jobs", { cache: "no-store" }).then((res) => {
    if (res.status === 401) throw new SignedOutError();
    if (!res.ok) throw new Error(`GET /api/admin/jobs ${res.status}`);
    return res.json();
  });
}

/**
 * The castings list (/admin). `signedIn` comes from the server, which checked the
 * admin cookie, so a signed-in admin never sees the password form flash up.
 * `next` is where to go after signing in (already checked to be an /admin/ page).
 */
export function CastingsPage({ signedIn, next }: { signedIn: boolean; next: string | null }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(() => (!signedIn ? "checking" : cachedJobs ? "ready" : "loading"));
  const [jobs, setJobs] = useState<Job[]>(() => (signedIn && cachedJobs) || []);
  const [showNewJob, setShowNewJob] = useState(false);
  const [newJobTitle, setNewJobTitle] = useState("");
  const [newJobType, setNewJobType] = useState<"casting" | "registration">("casting");
  const [newJobDesc, setNewJobDesc] = useState("");
  const [newShootDate, setNewShootDate] = useState("");
  const [newAssetConfig, setNewAssetConfig] = useState<AssetConfig>(DEFAULT_ASSET_CONFIG);
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editShootDate, setEditShootDate] = useState("");
  const [editAssetConfig, setEditAssetConfig] = useState<AssetConfig>(DEFAULT_ASSET_CONFIG);
  const [newBriefFile, setNewBriefFile] = useState<File | null>(null);
  const [editBriefFile, setEditBriefFile] = useState<File | null>(null);
  const [removeBrief, setRemoveBrief] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const [editError, setEditError] = useState("");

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

  const createJob = async () => {
    if (!newJobTitle.trim()) return;
    setCreating(true);
    setCreateError("");

    try {
      const formData = new FormData();
      formData.append("title", newJobTitle);
      formData.append("type", newJobType);
      formData.append("description", newJobDesc);
      if (newShootDate) formData.append("shoot_date", newShootDate);
      formData.append("asset_config", JSON.stringify(newAssetConfig));
      if (newBriefFile) formData.append("brief", newBriefFile);

      const res = await fetch("/api/admin/jobs", {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        setNewJobTitle("");
        setNewJobType("casting");
        setNewJobDesc("");
        setNewShootDate("");
        setNewAssetConfig(DEFAULT_ASSET_CONFIG);
        setNewBriefFile(null);
        setShowNewJob(false);
        setCreateError("");
        fetchJobs();
      } else {
        const data = await res.json().catch(() => ({}));
        setCreateError(data.error || "Failed to create. Try a different title.");
      }
    } catch {
      setCreateError("Network error. Please try again.");
    }
    setCreating(false);
  };

  const updateJob = async () => {
    if (!editingJob || !editTitle.trim()) return;
    setEditError("");

    try {
      const formData = new FormData();
      formData.append("id", editingJob.id);
      formData.append("title", editTitle);
      formData.append("description", editDesc);
      formData.append("shoot_date", editShootDate || "");
      formData.append("asset_config", JSON.stringify(editAssetConfig));
      if (editBriefFile) formData.append("brief", editBriefFile);
      if (removeBrief) formData.append("remove_brief", "true");

      const res = await fetch("/api/admin/jobs", {
        method: "PATCH",
        body: formData,
      });

      if (res.ok) {
        setEditingJob(null);
        setEditBriefFile(null);
        setRemoveBrief(false);
        setEditError("");
        fetchJobs();
      } else {
        const data = await res.json().catch(() => ({}));
        setEditError(data.error || "Failed to save changes.");
      }
    } catch {
      setEditError("Network error. Please try again.");
    }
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

  const toggleJobStatus = async (id: string, currentStatus: string) => {
    const newStatus = currentStatus === "open" ? "closed" : "open";
    // Optimistic UI update
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, status: newStatus } : j)));

    const res = await fetch("/api/admin/jobs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: newStatus }),
    });

    if (!res.ok) {
      // Revert on failure
      setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, status: currentStatus } : j)));
    }
  };

  const toggleJobVisibility = async (id: string, currentVisibility: string) => {
    const newVisibility = currentVisibility === "public" ? "private" : "public";
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, visibility: newVisibility } : j)));

    const res = await fetch("/api/admin/jobs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, visibility: newVisibility }),
    });

    if (!res.ok) {
      setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, visibility: currentVisibility } : j)));
    }
  };

  const sortedJobs = [...jobs].sort((a, b) => {
    switch (sortBy) {
      case "newest":
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      case "oldest":
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      case "title":
        return a.title.localeCompare(b.title);
      case "submissions":
        return (b.submissions?.[0]?.count || 0) - (a.submissions?.[0]?.count || 0);
      default:
        return 0;
    }
  });

  if (phase === "signed-out") {
    return <LoginForm onSignedIn={handleSignedIn} />;
  }
  if (phase === "checking") {
    // Same spot as the sign-in's logo, so nothing jumps whichever screen follows.
    return (
      <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 pb-[10vh]">
        <p role="status" className="sr-only">Checking you&apos;re signed in…</p>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <AdminHeader
        current="/admin"
        actions={
          <button
            type="button"
            onClick={() => { setShowNewJob(true); setCreateError(""); }}
            className="btn btn-primary btn-sm max-sm:hidden"
          >
            + New casting
          </button>
        }
      />

      <main id="main" className="mx-auto max-w-5xl px-5 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="text-2xl font-semibold">Castings</h1>
          {/* On phones the header has no room for it, so it sits next to the title. */}
          <button
            type="button"
            onClick={() => { setShowNewJob(true); setCreateError(""); }}
            className="btn btn-primary btn-sm sm:hidden"
          >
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

        {/* New Job Modal */}
        {showNewJob && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-6">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4 max-h-[90vh] overflow-y-auto">
              <h2 className="text-lg font-semibold">{newJobType === "registration" ? "New talent registration" : "New casting callout"}</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => setNewJobType("casting")}
                  className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition-colors ${newJobType === "casting" ? "bg-nice-black text-white" : "border border-nice-border text-gray-500 hover:border-gray-400"}`}
                >
                  Casting
                </button>
                <button
                  onClick={() => setNewJobType("registration")}
                  className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition-colors ${newJobType === "registration" ? "bg-nice-black text-white" : "border border-nice-border text-gray-500 hover:border-gray-400"}`}
                >
                  Registration
                </button>
              </div>
              <input
                type="text"
                value={newJobTitle}
                onChange={(e) => setNewJobTitle(e.target.value)}
                placeholder={newJobType === "registration" ? "e.g. Jane Smith" : "e.g. Summer Campaign 2026"}
                className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400"
              />
              {newJobType === "casting" && (
                <>
                  <textarea
                    value={newJobDesc}
                    onChange={(e) => setNewJobDesc(e.target.value)}
                    placeholder="Brief description (shown to applicants)"
                    rows={3}
                    className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400 resize-none"
                  />
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-gray-500">Shoot date</label>
                    <input
                      type="date"
                      value={newShootDate}
                      onChange={(e) => setNewShootDate(e.target.value)}
                      className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-gray-500">Shoot brief (PDF)</label>
                    {newBriefFile ? (
                      <div className="flex items-center gap-2 px-4 py-3 rounded-lg border border-nice-border bg-gray-50">
                        <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M4 18h12a2 2 0 002-2V6l-4-4H4a2 2 0 00-2 2v12a2 2 0 002 2zm6-10a1 1 0 011 1v4a1 1 0 01-2 0V9a1 1 0 011-1zm0 8a1 1 0 100-2 1 1 0 000 2z" />
                        </svg>
                        <span className="text-sm text-gray-600 truncate flex-1">{newBriefFile.name}</span>
                        <button
                          type="button"
                          onClick={() => setNewBriefFile(null)}
                          className="text-gray-400 hover:text-gray-600 text-sm"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <label className="block w-full px-4 py-3 rounded-lg border border-dashed border-nice-border text-sm text-gray-400 text-center cursor-pointer hover:border-gray-400 transition-colors">
                        Upload PDF
                        <input
                          type="file"
                          accept=".pdf"
                          onChange={(e) => setNewBriefFile(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>

                  <AssetConfigEditor
                    config={newAssetConfig}
                    onChange={setNewAssetConfig}
                  />
                </>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowNewJob(false);
                    setNewAssetConfig(DEFAULT_ASSET_CONFIG);
                    setNewBriefFile(null);
                  }}
                  className="px-6 py-2.5 rounded-full border border-nice-border text-sm font-medium hover:border-gray-400 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={createJob}
                  disabled={creating}
                  className="flex-1 py-2.5 rounded-full bg-nice-black text-white text-sm font-medium hover:bg-black transition-colors disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create"}
                </button>
              </div>
              {createError && (
                <p className="text-red-500 text-sm">{createError}</p>
              )}
            </div>
          </div>
        )}

        {/* Edit Job Modal */}
        {editingJob && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-6">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4 max-h-[90vh] overflow-y-auto">
              <h2 className="text-lg font-semibold">Edit callout</h2>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Title"
                className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400"
              />
              <textarea
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Brief description (shown to applicants)"
                rows={3}
                className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400 resize-none"
              />
              <div>
                <label className="block text-xs font-medium mb-1.5 text-gray-500">Shoot date</label>
                <input
                  type="date"
                  value={editShootDate}
                  onChange={(e) => setEditShootDate(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5 text-gray-500">Shoot brief (PDF)</label>
                {editBriefFile ? (
                  <div className="flex items-center gap-2 px-4 py-3 rounded-lg border border-nice-border bg-gray-50">
                    <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path d="M4 18h12a2 2 0 002-2V6l-4-4H4a2 2 0 00-2 2v12a2 2 0 002 2zm6-10a1 1 0 011 1v4a1 1 0 01-2 0V9a1 1 0 011-1zm0 8a1 1 0 100-2 1 1 0 000 2z" />
                    </svg>
                    <span className="text-sm text-gray-600 truncate flex-1">{editBriefFile.name}</span>
                    <button
                      type="button"
                      onClick={() => setEditBriefFile(null)}
                      className="text-gray-400 hover:text-gray-600 text-sm"
                    >
                      ✕
                    </button>
                  </div>
                ) : editingJob?.brief_url && !removeBrief ? (
                  <div className="flex items-center gap-2 px-4 py-3 rounded-lg border border-nice-border bg-gray-50">
                    <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path d="M4 18h12a2 2 0 002-2V6l-4-4H4a2 2 0 00-2 2v12a2 2 0 002 2zm6-10a1 1 0 011 1v4a1 1 0 01-2 0V9a1 1 0 011-1zm0 8a1 1 0 100-2 1 1 0 000 2z" />
                    </svg>
                    <a href={editingJob.brief_url} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-500 hover:text-blue-700 truncate flex-1">
                      View current brief
                    </a>
                    <button
                      type="button"
                      onClick={() => setRemoveBrief(true)}
                      className="text-gray-400 hover:text-gray-600 text-sm"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <label className="block w-full px-4 py-3 rounded-lg border border-dashed border-nice-border text-sm text-gray-400 text-center cursor-pointer hover:border-gray-400 transition-colors">
                    {removeBrief ? "Upload new PDF" : "Upload PDF"}
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={(e) => {
                        setEditBriefFile(e.target.files?.[0] || null);
                        setRemoveBrief(false);
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <AssetConfigEditor
                config={editAssetConfig}
                onChange={setEditAssetConfig}
              />

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setEditingJob(null);
                    setEditBriefFile(null);
                    setRemoveBrief(false);
                  }}
                  className="px-6 py-2.5 rounded-full border border-nice-border text-sm font-medium hover:border-gray-400 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={updateJob}
                  className="flex-1 py-2.5 rounded-full bg-nice-black text-white text-sm font-medium hover:bg-black transition-colors"
                >
                  Save
                </button>
              </div>
              {editError && (
                <p className="text-red-500 text-sm">{editError}</p>
              )}
            </div>
          </div>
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

        {/* Jobs List */}
        {phase === "loading" ? (
          <ListSkeleton />
        ) : phase === "error" ? (
          <ErrorState
            title="Couldn't load castings."
            message="Check your connection and try again."
            onRetry={retry}
            className="card"
          />
        ) : jobs.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-lg mb-2">No callouts yet</p>
            <p className="text-sm">
              Create your first casting callout to start receiving submissions.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sortedJobs.map((job) => (
              <CastingCard
                key={job.id}
                job={job}
                copied={copiedSlug === job.id}
                onCopy={() => {
                  navigator.clipboard.writeText(`${PUBLIC_ORIGIN}/${job.slug}`);
                  setCopiedSlug(job.id);
                  setTimeout(() => setCopiedSlug(null), 2000);
                }}
                onToggleVisibility={() => toggleJobVisibility(job.id, job.visibility || "public")}
                onToggleStatus={() => toggleJobStatus(job.id, job.status)}
                onEdit={() => {
                  setEditingJob(job);
                  setEditTitle(job.title);
                  setEditDesc(job.description);
                  setEditShootDate(job.shoot_date || "");
                  setEditAssetConfig(mergeConfig(job.asset_config));
                }}
                onDelete={() => setDeleteConfirm(job.id)}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      <p role="status" className="sr-only">Loading castings…</p>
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

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${
        on ? "bg-nice-black" : "bg-gray-200"
      }`}
    >
      <div
        className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${
          on ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function FieldToggle({ label, field, onToggle, onRequiredToggle }: { label: string; field: FieldConfig; onToggle: () => void; onRequiredToggle: () => void }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className={`text-xs ${field.enabled ? "text-gray-500" : "text-gray-300"}`}>{label}</span>
      <div className="flex items-center gap-2.5">
        {field.enabled && (
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={field.required}
              onChange={onRequiredToggle}
              className="rounded w-3 h-3"
            />
            <span className="text-[10px] text-gray-400">Req</span>
          </label>
        )}
        <button
          type="button"
          onClick={onToggle}
          className={`w-7 h-4 rounded-full transition-colors relative flex-shrink-0 ${
            field.enabled ? "bg-nice-black" : "bg-gray-200"
          }`}
        >
          <div
            className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${
              field.enabled ? "translate-x-3" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>
    </div>
  );
}

function AssetConfigEditor({
  config,
  onChange,
}: {
  config: AssetConfig;
  onChange: (config: AssetConfig) => void;
}) {
  return (
    <div className="border-t border-nice-border pt-4 space-y-4">
      {/* About You fields */}
      <div>
        <h3 className="text-sm font-medium text-gray-700 mb-3">About You fields</h3>
        <div className="p-3 rounded-lg border border-nice-border space-y-1">
          <p className="text-xs text-gray-400 mb-2">Name and email are always required</p>
          <FieldToggle
            label="Phone"
            field={config.about.fields.phone}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, phone: { ...config.about.fields.phone, enabled: !config.about.fields.phone.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, phone: { ...config.about.fields.phone, required: !config.about.fields.phone.required } } } })}
          />
          <FieldToggle
            label="Instagram"
            field={config.about.fields.instagram}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, instagram: { ...config.about.fields.instagram, enabled: !config.about.fields.instagram.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, instagram: { ...config.about.fields.instagram, required: !config.about.fields.instagram.required } } } })}
          />
          <FieldToggle
            label="Date of birth"
            field={config.about.fields.date_of_birth}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, date_of_birth: { ...config.about.fields.date_of_birth, enabled: !config.about.fields.date_of_birth.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, date_of_birth: { ...config.about.fields.date_of_birth, required: !config.about.fields.date_of_birth.required } } } })}
          />
          <FieldToggle
            label="Gender"
            field={config.about.fields.gender}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, gender: { ...config.about.fields.gender, enabled: !config.about.fields.gender.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, gender: { ...config.about.fields.gender, required: !config.about.fields.gender.required } } } })}
          />
        </div>
      </div>

      {/* Measurements */}
      <div>
        <h3 className="text-sm font-medium text-gray-700 mb-3">Form sections</h3>
        <div className="space-y-3">
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center gap-2">
              <Toggle
                on={config.measurements.enabled}
                onToggle={() => onChange({ ...config, measurements: { ...config.measurements, enabled: !config.measurements.enabled } })}
              />
              <span className="text-sm font-medium">Measurements</span>
            </div>
            {config.measurements.enabled && (
              <div className="mt-2 pl-11 space-y-1">
                <FieldToggle
                  label="Height"
                  field={config.measurements.fields.height_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, height_cm: { ...config.measurements.fields.height_cm, enabled: !config.measurements.fields.height_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, height_cm: { ...config.measurements.fields.height_cm, required: !config.measurements.fields.height_cm.required } } } })}
                />
                <FieldToggle
                  label="Bust"
                  field={config.measurements.fields.bust_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, bust_cm: { ...config.measurements.fields.bust_cm, enabled: !config.measurements.fields.bust_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, bust_cm: { ...config.measurements.fields.bust_cm, required: !config.measurements.fields.bust_cm.required } } } })}
                />
                <FieldToggle
                  label="Waist"
                  field={config.measurements.fields.waist_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, waist_cm: { ...config.measurements.fields.waist_cm, enabled: !config.measurements.fields.waist_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, waist_cm: { ...config.measurements.fields.waist_cm, required: !config.measurements.fields.waist_cm.required } } } })}
                />
                <FieldToggle
                  label="Hips"
                  field={config.measurements.fields.hips_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hips_cm: { ...config.measurements.fields.hips_cm, enabled: !config.measurements.fields.hips_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hips_cm: { ...config.measurements.fields.hips_cm, required: !config.measurements.fields.hips_cm.required } } } })}
                />
                <FieldToggle
                  label="Shoe size"
                  field={config.measurements.fields.shoe_size}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, shoe_size: { ...config.measurements.fields.shoe_size, enabled: !config.measurements.fields.shoe_size.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, shoe_size: { ...config.measurements.fields.shoe_size, required: !config.measurements.fields.shoe_size.required } } } })}
                />
                <FieldToggle
                  label="Hair colour"
                  field={config.measurements.fields.hair_color}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hair_color: { ...config.measurements.fields.hair_color, enabled: !config.measurements.fields.hair_color.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hair_color: { ...config.measurements.fields.hair_color, required: !config.measurements.fields.hair_color.required } } } })}
                />
                <FieldToggle
                  label="Eye colour"
                  field={config.measurements.fields.eye_color}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, eye_color: { ...config.measurements.fields.eye_color, enabled: !config.measurements.fields.eye_color.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, eye_color: { ...config.measurements.fields.eye_color, required: !config.measurements.fields.eye_color.required } } } })}
                />
              </div>
            )}
          </div>

          {/* Digis */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.digis.enabled}
                  onToggle={() => onChange({ ...config, digis: { ...config.digis, enabled: !config.digis.enabled } })}
                />
                <span className="text-sm font-medium">Digitals</span>
              </div>
              {config.digis.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.digis.required}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.digis.enabled && (
              <div className="flex gap-3 mt-2 pl-11">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Min</span>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={config.digis.min}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, min: parseInt(e.target.value) || 1 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Max</span>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={config.digis.max}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, max: parseInt(e.target.value) || 8 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Portfolio */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.portfolio.enabled}
                  onToggle={() => onChange({ ...config, portfolio: { ...config.portfolio, enabled: !config.portfolio.enabled } })}
                />
                <span className="text-sm font-medium">Portfolio</span>
              </div>
              {config.portfolio.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.portfolio.required}
                    onChange={(e) => onChange({ ...config, portfolio: { ...config.portfolio, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.portfolio.enabled && (
              <div className="flex gap-3 mt-2 pl-11">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Max</span>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={config.portfolio.max}
                    onChange={(e) => onChange({ ...config, portfolio: { ...config.portfolio, max: parseInt(e.target.value) || 10 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Self Tape */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.self_tape.enabled}
                  onToggle={() => onChange({ ...config, self_tape: { ...config.self_tape, enabled: !config.self_tape.enabled } })}
                />
                <span className="text-sm font-medium">Self tape</span>
              </div>
              {config.self_tape.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.self_tape.required}
                    onChange={(e) => onChange({ ...config, self_tape: { ...config.self_tape, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.self_tape.enabled && (
              <p className="text-xs text-gray-400 mt-2 pl-11">
                Applicants will paste a link (YouTube, Vimeo, Google Drive, etc.)
              </p>
            )}
          </div>

          {/* Previous Work */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.previous_work.enabled}
                  onToggle={() => onChange({ ...config, previous_work: { ...config.previous_work, enabled: !config.previous_work.enabled } })}
                />
                <span className="text-sm font-medium">Previous work</span>
              </div>
              {config.previous_work.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.previous_work.required}
                    onChange={(e) => onChange({ ...config, previous_work: { ...config.previous_work, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.previous_work.enabled && (
              <p className="text-xs text-gray-400 mt-2 pl-11">
                Applicants paste links to examples of past work (one per line).
              </p>
            )}
          </div>

          {/* Experience */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center gap-2">
              <Toggle
                on={config.experience.enabled}
                onToggle={() => onChange({ ...config, experience: { enabled: !config.experience.enabled } })}
              />
              <span className="text-sm font-medium">Experience</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
