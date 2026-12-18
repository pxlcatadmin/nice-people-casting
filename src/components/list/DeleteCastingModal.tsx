"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { plural, submissionCount, type ListJob } from "./types";

/**
 * "Delete “Summer Swim”?" with what goes with it (submissions, live client links),
 * progress while it runs and a plain message if it fails. Mount with key={job.id}.
 */
export function DeleteCastingModal({
  job,
  onClose,
  onDeleted,
  onGone,
  onCloseInstead,
  onSignedOut,
}: {
  job: ListJob;
  onClose: () => void;
  onDeleted: () => void;
  /** Someone else deleted it already. */
  onGone: () => void;
  /** Close applications instead of deleting. */
  onCloseInstead: () => void;
  onSignedOut: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const isReg = job.type === "registration";
  const count = submissionCount(job);
  const links = job.active_links ?? 0;

  async function remove() {
    setDeleting(true);
    setError("");
    try {
      const res = await fetch("/api/admin/jobs", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id }),
      });
      if (res.status === 401) return onSignedOut();
      if (res.status === 404) return onGone();
      if (res.ok) return onDeleted();
      setError("Couldn't delete it. Try again.");
    } catch {
      setError("Couldn't delete it. Check your connection and try again.");
    }
    setDeleting(false);
  }

  let body: string;
  if (isReg) {
    body = count > 0 ? "This deletes the registration and the signed details that came with it." : "This deletes the registration.";
  } else {
    body = count > 0 ? `This deletes the casting and its ${plural(count, "submission")}.` : "This deletes the casting. It has no submissions yet.";
    if (links > 0) body += ` ${links === 1 ? "Its client link stops" : `Its ${links} client links stop`} working too.`;
  }

  return (
    <Modal
      open
      role="alertdialog"
      onClose={onClose}
      title={`Delete “${job.title}”?`}
      size="sm"
      dismissible={!deleting}
      footer={
        <>
          {error && (
            <p role="alert" className="error-text w-full text-[13px]">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={deleting} data-autofocus="">
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={remove} disabled={deleting}>
            {deleting && <Spinner />}
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </>
      }
    >
      <p className="text-sm text-neutral-600">{body} This can&apos;t be undone.</p>
      {!isReg && job.status === "open" && count > 0 && (
        <p className="mt-3 text-sm text-neutral-600">
          Only want to stop new applications?{" "}
          <button
            type="button"
            onClick={onCloseInstead}
            disabled={deleting}
            className="font-medium text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black"
          >
            Close it instead
          </button>
          .
        </p>
      )}
    </Modal>
  );
}
