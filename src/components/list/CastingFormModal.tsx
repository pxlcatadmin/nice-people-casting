"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Modal } from "@/components/ui/Modal";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm } from "@/components/ui/UIProvider";
import { AssetConfigEditor } from "./AssetConfigEditor";
import { DEFAULT_ASSET_CONFIG, assetConfigError, mergeConfig, type AssetConfig } from "./assetConfig";
import type { ListJob } from "./types";

export type CastingType = "casting" | "registration";

/** What the New casting form holds. Kept by the page until Create succeeds. */
export interface CastingDraft {
  type: CastingType;
  title: string;
  description: string;
  shootDate: string;
  config: AssetConfig;
  briefFile: File | null;
}

export function emptyDraft(): CastingDraft {
  return { type: "casting", title: "", description: "", shootDate: "", config: DEFAULT_ASSET_CONFIG, briefFile: null };
}

export function isDraftDirty(d: CastingDraft) {
  return (
    d.type !== "casting" ||
    d.title.trim() !== "" ||
    d.description.trim() !== "" ||
    d.shootDate !== "" ||
    d.briefFile !== null ||
    JSON.stringify(d.config) !== JSON.stringify(DEFAULT_ASSET_CONFIG)
  );
}

/** The server's message for a 400 (it's written for people); a plain fallback otherwise. */
async function errorMessage(res: Response, fallback: string) {
  const data = await res.json().catch(() => null);
  if (res.status !== 400) console.warn(`Request failed (${res.status}):`, data?.error ?? data);
  return res.status === 400 && typeof data?.error === "string" ? data.error : fallback;
}

/** Puts the cursor in the first field marked invalid inside the form, scrolling it into view. */
function focusFirstInvalid(formId: string) {
  const el = document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]');
  el?.focus();
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

// Top-aligned on desktop and a steady full-height sheet on phones, so switching
// Casting / Registration (which changes how much the form holds) never makes it jump.
const PANEL = "max-sm:h-[92dvh] sm:self-start sm:mt-[6vh]";

/* ------------------------------------------------------------------ */
/* New casting                                                         */
/* ------------------------------------------------------------------ */

export function NewCastingModal({
  open,
  draft,
  onDraftChange,
  onClose,
  onCreated,
  onSignedOut,
}: {
  open: boolean;
  draft: CastingDraft;
  onDraftChange: (draft: CastingDraft) => void;
  onClose: () => void;
  onCreated: (job: ListJob) => void;
  onSignedOut: () => void;
}) {
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [titleError, setTitleError] = useState("");

  const patch = (p: Partial<CastingDraft>) => onDraftChange({ ...draft, ...p });
  const isReg = draft.type === "registration";

  const close = () => {
    setError("");
    setTitleError("");
    onClose();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    if (!draft.title.trim()) {
      setTitleError(isReg ? "Add the person's name." : "Give the casting a title.");
      titleRef.current?.focus();
      return;
    }
    const configProblem = isReg ? null : assetConfigError(draft.config);
    if (configProblem) {
      setError(configProblem);
      focusFirstInvalid(formId);
      return;
    }
    setCreating(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("title", draft.title.trim());
      formData.append("type", draft.type);
      if (!isReg) {
        formData.append("description", draft.description);
        if (draft.shootDate) formData.append("shoot_date", draft.shootDate);
        formData.append("asset_config", JSON.stringify(draft.config));
        if (draft.briefFile) formData.append("brief", draft.briefFile);
      }
      const res = await fetch("/api/admin/jobs", { method: "POST", body: formData });
      if (res.status === 401) {
        onSignedOut();
      } else if (res.ok) {
        const job = (await res.json()) as ListJob;
        setCreating(false);
        onCreated(job);
        return;
      } else {
        setError(await errorMessage(res, "Couldn't create the casting. Try again."));
      }
    } catch {
      setError("Couldn't create the casting. Check your connection and try again.");
    }
    setCreating(false);
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={isReg ? "New registration" : "New casting"}
      size="md"
      dismissible={!creating}
      className={PANEL}
      footer={
        <>
          {error && (
            <p role="alert" className="error-text w-full text-[13px]">
              {error}
            </p>
          )}
          {isDraftDirty(draft) && (
            <button
              type="button"
              className="btn btn-ghost mr-auto -ml-3"
              disabled={creating}
              onClick={() => {
                onDraftChange(emptyDraft());
                setError("");
                setTitleError("");
                titleRef.current?.focus();
              }}
            >
              Clear form
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={close} disabled={creating}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={creating}>
            {creating && <Spinner />}
            {creating ? "Creating…" : "Create"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-5">
        <div className="segmented w-full" role="group" aria-label="What are you making?">
          {(["casting", "registration"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={draft.type === t}
              onClick={() => patch({ type: t })}
              className="flex-1 justify-center"
            >
              {t === "casting" ? "Casting" : "Registration"}
            </button>
          ))}
        </div>

        <TitleField
          inputRef={titleRef}
          value={draft.title}
          onChange={(title) => {
            patch({ title });
            if (titleError) setTitleError("");
          }}
          error={titleError}
          placeholder={isReg ? "e.g. Jane Smith" : "e.g. Summer Campaign 2026"}
          autoFocus
        />

        {!isReg && (
          <>
            <DescriptionField value={draft.description} onChange={(description) => patch({ description })} />
            <ShootDateField value={draft.shootDate} onChange={(shootDate) => patch({ shootDate })} />
            <BriefField
              file={draft.briefFile}
              onFile={(briefFile) => patch({ briefFile })}
            />
            <AssetConfigEditor
              config={draft.config}
              onChange={(config) => {
                patch({ config });
                if (error && !assetConfigError(config)) setError("");
              }}
            />
          </>
        )}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Edit                                                                */
/* ------------------------------------------------------------------ */

/** Mount with key={job.id} so each casting starts from its own saved values. */
export function EditCastingModal({
  job,
  onClose,
  onSaved,
  onSignedOut,
}: {
  job: ListJob;
  onClose: () => void;
  onSaved: (job: ListJob) => void;
  onSignedOut: () => void;
}) {
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const [initial] = useState(() => ({
    title: job.title,
    description: job.description || "",
    shootDate: job.shoot_date || "",
    config: mergeConfig(job.asset_config),
  }));
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [shootDate, setShootDate] = useState(initial.shootDate);
  const [config, setConfig] = useState<AssetConfig>(initial.config);
  const [briefFile, setBriefFile] = useState<File | null>(null);
  const [removeBrief, setRemoveBrief] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [titleError, setTitleError] = useState("");

  const dirty =
    title !== initial.title ||
    description !== initial.description ||
    shootDate !== initial.shootDate ||
    briefFile !== null ||
    removeBrief ||
    JSON.stringify(config) !== JSON.stringify(initial.config);

  async function requestClose() {
    if (saving) return;
    if (
      dirty &&
      !(await confirm({
        title: "Discard your changes?",
        body: `Your edits to “${job.title}” won't be saved.`,
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        danger: true,
      }))
    ) {
      return;
    }
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) {
      setTitleError("Give the casting a title.");
      titleRef.current?.focus();
      return;
    }
    const configProblem = assetConfigError(config);
    if (configProblem) {
      setError(configProblem);
      focusFirstInvalid(formId);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("id", job.id);
      formData.append("title", title.trim());
      formData.append("description", description);
      formData.append("shoot_date", shootDate || "");
      formData.append("asset_config", JSON.stringify(config));
      if (briefFile) formData.append("brief", briefFile);
      if (removeBrief) formData.append("remove_brief", "true");
      const res = await fetch("/api/admin/jobs", { method: "PATCH", body: formData });
      if (res.status === 401) {
        onSignedOut();
      } else if (res.ok) {
        const saved = (await res.json()) as ListJob;
        onSaved(saved);
        return;
      } else {
        setError(await errorMessage(res, "Couldn't save your changes. Try again."));
      }
    } catch {
      setError("Couldn't save your changes. Check your connection and try again.");
    }
    setSaving(false);
  }

  return (
    <Modal
      open
      onClose={requestClose}
      title="Edit casting"
      size="md"
      dismissible={!saving}
      className={PANEL}
      footer={
        <>
          {error && (
            <p role="alert" className="error-text w-full text-[13px]">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-secondary" onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={saving}>
            {saving && <Spinner />}
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-5">
        <TitleField
          inputRef={titleRef}
          value={title}
          onChange={(v) => {
            setTitle(v);
            if (titleError) setTitleError("");
          }}
          error={titleError}
          placeholder="Title"
          autoFocus
        />
        <DescriptionField value={description} onChange={setDescription} />
        <ShootDateField value={shootDate} onChange={setShootDate} />
        <BriefField
          file={briefFile}
          onFile={(f) => {
            setBriefFile(f);
            if (f) setRemoveBrief(false);
          }}
          currentUrl={removeBrief ? null : job.brief_url}
          onRemoveCurrent={() => setRemoveBrief(true)}
          removed={removeBrief}
        />
        <AssetConfigEditor
          config={config}
          onChange={(next) => {
            setConfig(next);
            if (error && !assetConfigError(next)) setError("");
          }}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Fields                                                              */
/* ------------------------------------------------------------------ */

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="error-text mt-1.5 text-[13px]">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="hint mt-1.5">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function TitleField({
  inputRef,
  value,
  onChange,
  error,
  placeholder,
  autoFocus,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (v: string) => void;
  error: string;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label="Title" error={error}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        // data-autofocus, not autoFocus: the dialog first notes what opened it (to hand focus back), then focuses this.
        data-autofocus={autoFocus ? "" : undefined}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="field"
      />
    </Field>
  );
}

function DescriptionField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field id={id} label="Description" hint="Shown to applicants.">
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        aria-describedby={`${id}-hint`}
        className="field resize-y"
      />
    </Field>
  );
}

function ShootDateField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field id={id} label="Shoot date">
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className="field" />
    </Field>
  );
}

function PdfIcon() {
  return (
    <svg className="size-4 shrink-0 text-red-600" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 18h12a2 2 0 002-2V6l-4-4H4a2 2 0 00-2 2v12a2 2 0 002 2zm6-10a1 1 0 011 1v4a1 1 0 01-2 0V9a1 1 0 011-1zm0 8a1 1 0 100-2 1 1 0 000 2z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function BriefField({
  file,
  onFile,
  currentUrl,
  onRemoveCurrent,
  removed,
}: {
  file: File | null;
  onFile: (f: File | null) => void;
  currentUrl?: string | null;
  onRemoveCurrent?: () => void;
  removed?: boolean;
}) {
  const id = useId();
  const [error, setError] = useState("");

  return (
    <div>
      <p id={`${id}-label`} className="label">
        Shoot brief (PDF)
      </p>
      {file ? (
        <div className="flex h-11 items-center gap-2 rounded-lg border border-nice-border bg-neutral-50 pl-4 pr-1.5">
          <PdfIcon />
          <span className="min-w-0 flex-1 truncate text-sm text-neutral-600">{file.name}</span>
          <IconButton aria-label="Remove PDF" onClick={() => onFile(null)}>
            <CloseIcon />
          </IconButton>
        </div>
      ) : currentUrl ? (
        <div className="flex h-11 items-center gap-2 rounded-lg border border-nice-border bg-neutral-50 pl-4 pr-1.5">
          <PdfIcon />
          <a
            href={currentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 truncate text-sm text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black"
          >
            View current brief
          </a>
          <IconButton aria-label="Remove PDF" onClick={onRemoveCurrent}>
            <CloseIcon />
          </IconButton>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex h-11 w-full items-center justify-center rounded-lg border border-dashed border-nice-border text-sm text-neutral-500 hover:border-neutral-400 hover:text-nice-black has-[:focus-visible]:border-nice-black has-[:focus-visible]:text-nice-black"
        >
          {removed ? "Upload a new PDF" : "Upload PDF"}
          <input
            id={id}
            type="file"
            accept="application/pdf,.pdf"
            aria-labelledby={`${id}-label`}
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              e.target.value = "";
              if (f && !/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
                setError("Choose a PDF file.");
                return;
              }
              setError("");
              onFile(f);
            }}
            className="sr-only"
          />
        </label>
      )}
      {removed && !file && <p className="hint mt-1.5">The current brief will be removed when you save.</p>}
      {error && <p className="error-text mt-1.5 text-[13px]">{error}</p>}
    </div>
  );
}
