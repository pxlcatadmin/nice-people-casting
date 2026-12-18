"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Modal } from "@/components/ui/Modal";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm } from "@/components/ui/UIProvider";
import { AssetConfigEditor } from "./AssetConfigEditor";
import { DEFAULT_ASSET_CONFIG, assetConfigError, mergeConfig, type AssetConfig } from "./assetConfig";
import { slugProblem, slugify } from "./slug";
import { PUBLIC_ORIGIN, type ListJob } from "./types";

export type CastingType = "casting" | "registration";

/** What the New casting form holds. Kept by the page until Create succeeds. */
export interface CastingDraft {
  type: CastingType;
  title: string;
  description: string;
  shootDate: string;
  config: AssetConfig;
  briefFile: File | null;
  visibility: "public" | "private";
  /** false: create it closed, to open later. */
  openNow: boolean;
  /** A link name the admin typed; empty means "made from the title". */
  slug: string;
  /** Set when the draft is a copy of another casting. */
  copiedFrom?: string;
}

export function emptyDraft(): CastingDraft {
  return {
    type: "casting",
    title: "",
    description: "",
    shootDate: "",
    config: DEFAULT_ASSET_CONFIG,
    briefFile: null,
    visibility: "public",
    openNow: true,
    slug: "",
  };
}

/** A new draft that copies a casting's words and form settings (not its dates, brief or link). */
export function draftFrom(job: ListJob): CastingDraft {
  return {
    ...emptyDraft(),
    title: `${job.title} (copy)`,
    description: job.description || "",
    config: mergeConfig(job.asset_config),
    visibility: job.visibility === "private" ? "private" : "public",
    copiedFrom: job.title,
  };
}

export function isDraftDirty(d: CastingDraft) {
  return (
    d.type !== "casting" ||
    d.title.trim() !== "" ||
    d.description.trim() !== "" ||
    d.shootDate !== "" ||
    d.briefFile !== null ||
    d.visibility !== "public" ||
    !d.openNow ||
    d.slug !== "" ||
    !!d.copiedFrom ||
    JSON.stringify(d.config) !== JSON.stringify(DEFAULT_ASSET_CONFIG)
  );
}

/** The server's message for a 400 (it's written for people); a plain fallback otherwise. */
async function errorMessage(res: Response, fallback: string) {
  const data = await res.json().catch(() => null);
  if (res.status !== 400) console.warn(`Request failed (${res.status}):`, data?.error ?? data);
  return res.status === 400 && typeof data?.error === "string" ? data.error : fallback;
}

/**
 * The dialog footer's message: a save error (read out), or a quiet pointer to a form
 * setting that needs fixing (that one is read out next to the setting itself).
 */
function FooterMessage({ error, settingsProblem }: { error: string; settingsProblem: boolean }) {
  if (error) {
    return (
      <p role="alert" className="error-text w-full text-[13px]">
        {error}
      </p>
    );
  }
  if (settingsProblem) return <p className="error-text w-full text-[13px]">Fix the highlighted setting above.</p>;
  return null;
}

/** Puts the cursor in the first field marked invalid inside the form, scrolling it into view. */
function focusFirstInvalid(formId: string) {
  const el = document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]');
  el?.focus();
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
}

// A steady full-height sheet on phones (and align="top" on desktop), so switching
// Casting / Registration (which changes how much the form holds) never makes it jump.
const PANEL = "max-sm:h-[92dvh]";

/* ------------------------------------------------------------------ */
/* New casting                                                         */
/* ------------------------------------------------------------------ */

export function NewCastingModal({
  open,
  draft,
  existing,
  onDraftChange,
  onClose,
  onCreated,
  onSignedOut,
}: {
  open: boolean;
  draft: CastingDraft;
  /** Castings already in the list, to preview the link and spot repeats. */
  existing: ListJob[];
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
  const [slugError, setSlugError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Create was pressed with a count problem in the form settings. */
  const [configChecked, setConfigChecked] = useState(false);

  const patch = (p: Partial<CastingDraft>) => onDraftChange({ ...draft, ...p });
  const isReg = draft.type === "registration";
  const noun = isReg ? "registration" : "casting";

  const takenSlugs = new Set(existing.map((j) => j.slug));
  const autoSlug = suggestSlug(draft.title, takenSlugs);
  const sameTitle = draft.title.trim()
    ? existing.find((j) => j.title.trim().toLowerCase() === draft.title.trim().toLowerCase())
    : undefined;

  const close = () => {
    setError("");
    setTitleError("");
    setSlugError("");
    setConfigChecked(false);
    onClose();
  };

  function checkSlug(slug: string) {
    if (!slug) return "";
    return slugProblem(slug) ?? (takenSlugs.has(slug) ? "Another casting already uses this link." : "");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    if (!draft.title.trim()) {
      setTitleError(isReg ? "Give the registration a title." : "Give the casting a title.");
      titleRef.current?.focus();
      return;
    }
    const linkProblem = checkSlug(draft.slug);
    if (linkProblem) {
      setSlugError(linkProblem);
      focusFirstInvalid(formId);
      return;
    }
    if (!isReg && assetConfigError(draft.config)) {
      setError("");
      setConfigChecked(true);
      setSettingsOpen(true);
      requestAnimationFrame(() => focusFirstInvalid(formId));
      return;
    }
    setCreating(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("title", draft.title.trim());
      formData.append("type", draft.type);
      if (draft.slug) formData.append("slug", draft.slug);
      formData.append("status", draft.openNow ? "open" : "closed");
      if (!isReg) {
        formData.append("visibility", draft.visibility);
        formData.append("description", draft.description);
        if (draft.shootDate) formData.append("shoot_date", draft.shootDate);
        formData.append("asset_config", JSON.stringify(draft.config));
        if (draft.briefFile) formData.append("brief", draft.briefFile);
      } else {
        // A registration's form is fixed and ignores these settings, but store the
        // standard ones (as the list always has), not the database's old default.
        formData.append("asset_config", JSON.stringify(DEFAULT_ASSET_CONFIG));
      }
      const res = await fetch("/api/admin/jobs", { method: "POST", body: formData });
      if (res.status === 401) {
        onSignedOut();
      } else if (res.ok) {
        const job = (await res.json()) as ListJob;
        setCreating(false);
        setSettingsOpen(false);
        onCreated(job);
        return;
      } else {
        setError(await errorMessage(res, `Couldn't create the ${noun}. Try again.`));
      }
    } catch {
      setError(`Couldn't create the ${noun}. Check your connection and try again.`);
    }
    setCreating(false);
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={isReg ? "New registration" : "New casting"}
      description={draft.copiedFrom ? `A copy of “${draft.copiedFrom}”, with the same description and form settings.` : undefined}
      size="md"
      dismissible={!creating}
      align="top"
      className={PANEL}
      footer={
        <>
          <FooterMessage error={error} settingsProblem={configChecked && !isReg && !!assetConfigError(draft.config)} />
          {isDraftDirty(draft) && (
            <button
              type="button"
              className="btn btn-ghost mr-auto -ml-3"
              disabled={creating}
              onClick={() => {
                onDraftChange(emptyDraft());
                setError("");
                setTitleError("");
                setSlugError("");
                setConfigChecked(false);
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

        <div>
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
          {sameTitle && !titleError && (
            <p className="hint mt-1.5">You already have one called “{sameTitle.title}”.</p>
          )}
          <LinkField
            slug={draft.slug}
            autoSlug={autoSlug}
            error={slugError}
            onChange={(slug) => {
              patch({ slug });
              setSlugError(checkSlug(slug));
            }}
          />
        </div>

        {!isReg && (
          <>
            <DescriptionField value={draft.description} onChange={(description) => patch({ description })} />
            <ShootDateField value={draft.shootDate} onChange={(shootDate) => patch({ shootDate })} />
            <BriefField file={draft.briefFile} onFile={(briefFile) => patch({ briefFile })} />
            <VisibilityField value={draft.visibility} onChange={(visibility) => patch({ visibility })} />
          </>
        )}

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={draft.openNow}
            onChange={(e) => patch({ openNow: e.target.checked })}
            className="mt-0.5 size-4 shrink-0 cursor-pointer rounded accent-nice-black"
          />
          <span>
            <span className="block text-sm text-nice-black">{isReg ? "Open for signing now" : "Open for applications now"}</span>
            <span className="hint mt-0.5 block">Untick to set it up first and open it later from the list.</span>
          </span>
        </label>

        {!isReg && (
          <FormSettings
            config={draft.config}
            open={settingsOpen}
            showErrors={configChecked}
            onToggle={() => setSettingsOpen((o) => !o)}
            onChange={(config) => {
              patch({ config });
              if (configChecked && !assetConfigError(config)) setConfigChecked(false);
            }}
          />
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Save was pressed with a count problem in the form settings. */
  const [configChecked, setConfigChecked] = useState(false);
  const isReg = job.type === "registration";
  const noun = isReg ? "registration" : "casting";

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
      setTitleError(`Give the ${noun} a title.`);
      titleRef.current?.focus();
      return;
    }
    if (!isReg && assetConfigError(config)) {
      setError("");
      setConfigChecked(true);
      setSettingsOpen(true);
      requestAnimationFrame(() => focusFirstInvalid(formId));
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
      if (briefFile) formData.append("brief", briefFile);
      if (removeBrief) formData.append("remove_brief", "true");
      // A registration's form is fixed, but its settings are saved in the
      // standard shape, the same as the live site always has (skipped only if
      // they're somehow invalid, since they can't be changed here).
      if (!isReg || !assetConfigError(config)) formData.append("asset_config", JSON.stringify(config));
      const res = await fetch("/api/admin/jobs", { method: "PATCH", body: formData });
      if (res.status === 401) {
        onSignedOut();
      } else if (res.ok) {
        const saved = (await res.json()) as ListJob;
        onSaved(saved);
        return;
      } else {
        setError(
          res.status === 404 ? `This ${noun} has been deleted.` : await errorMessage(res, "Couldn't save your changes. Try again."),
        );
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
      title={isReg ? "Edit registration" : "Edit casting"}
      size="md"
      dismissible={!saving}
      align="top"
      className={PANEL}
      footer={
        <>
          <FooterMessage error={error} settingsProblem={configChecked && !isReg && !!assetConfigError(config)} />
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
        {/* Registrations show these on their first screen too, so they stay editable. */}
        <DescriptionField
          value={description}
          onChange={setDescription}
          hint={isReg ? "Shown at the start of the registration." : undefined}
        />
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
        {!isReg && (
          <FormSettings
            config={config}
            open={settingsOpen}
            showErrors={configChecked}
            onToggle={() => setSettingsOpen((o) => !o)}
            onChange={(next) => {
              setConfig(next);
              if (configChecked && !assetConfigError(next)) setConfigChecked(false);
            }}
          />
        )}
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

function DescriptionField({ value, onChange, hint = "Shown to applicants." }: { value: string; onChange: (v: string) => void; hint?: string }) {
  const id = useId();
  return (
    <Field id={id} label="Description" hint={hint}>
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

/* ------------------------------------------------------------------ */
/* Link, visibility and form settings                                  */
/* ------------------------------------------------------------------ */

/** The link the API will make from a title (it adds -2, -3… to repeats). */
function suggestSlug(title: string, taken: Set<string>) {
  let base = slugify(title);
  if (!base) return "";
  if (slugProblem(base)) base = `${base}-casting`;
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

const LINK_HOST = PUBLIC_ORIGIN.replace(/^https?:\/\//, "");

/** "Link: casting.nicepeople.au/summer-swim  Change". Change lets you type your own. */
function LinkField({
  slug,
  autoSlug,
  error,
  onChange,
}: {
  slug: string;
  autoSlug: string;
  error: string;
  onChange: (slug: string) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const showEditor = editing || slug !== "";

  if (!showEditor) {
    return (
      <p className="mt-1.5 flex min-w-0 items-center gap-1 text-xs text-neutral-500">
        <span className="min-w-0 truncate">
          Link: {LINK_HOST}/<span className="text-neutral-700">{autoSlug || "…"}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setEditing(true);
            onChange(autoSlug);
            requestAnimationFrame(() => inputRef.current?.select());
          }}
          className="shrink-0 rounded px-1 font-medium text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black"
        >
          Change
        </button>
      </p>
    );
  }

  return (
    <div className="mt-3">
      <label htmlFor={id} className="label">
        Link
      </label>
      <div
        className={`flex h-11 items-center rounded-lg border bg-white pl-4 text-sm has-[:focus]:border-nice-black has-[:focus]:shadow-[0_0_0_3px_rgb(0_0_0/0.08)] ${
          error ? "border-red-300" : "border-nice-border"
        }`}
      >
        <span className="shrink-0 text-neutral-500 max-sm:hidden">{LINK_HOST}/</span>
        <span className="shrink-0 text-neutral-500 sm:hidden">/</span>
        <input
          ref={inputRef}
          id={id}
          value={slug}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
          onBlur={() => {
            if (!slug) setEditing(false);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-help`}
          className="h-full min-w-0 flex-1 bg-transparent pr-4 outline-none focus-visible:shadow-none"
        />
      </div>
      <p id={`${id}-help`} className={`mt-1.5 text-[13px] ${error ? "error-text" : "hint"}`}>
        {error || "Lowercase letters, numbers and dashes. You can't change it after you create it."}
      </p>
    </div>
  );
}

function VisibilityField({ value, onChange }: { value: "public" | "private"; onChange: (v: "public" | "private") => void }) {
  const id = useId();
  return (
    <div>
      <p id={id} className="label">
        Who can see it
      </p>
      <div className="segmented" role="group" aria-labelledby={id}>
        <button type="button" aria-pressed={value === "public"} onClick={() => onChange("public")}>
          Public
        </button>
        <button type="button" aria-pressed={value === "private"} onClick={() => onChange("private")}>
          Private
        </button>
      </div>
      <p className="hint mt-1.5">
        {value === "public"
          ? "Listed on the castings page for anyone to find."
          : "Not on the public castings page. Only people you send the link to can apply."}
      </p>
    </div>
  );
}

/** "Asks for measurements, 4–8 digitals and experience." */
function configSummary(c: AssetConfig) {
  const parts: string[] = [];
  if (c.measurements.enabled) parts.push("measurements");
  if (c.digis.enabled) parts.push(c.digis.required ? `${c.digis.min}–${c.digis.max} digitals` : "digitals (optional)");
  if (c.portfolio.enabled) parts.push(c.portfolio.required ? "a portfolio" : "a portfolio (optional)");
  if (c.self_tape.enabled) parts.push(c.self_tape.required ? "a self tape" : "a self tape (optional)");
  if (c.previous_work.enabled) parts.push(c.previous_work.required ? "previous work" : "previous work (optional)");
  if (c.experience.enabled) parts.push("experience");
  if (parts.length === 0) return "Asks for name, email and the About you details only.";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Asks for ${list}.`;
}

/** The application form settings, folded away until you want them. */
function FormSettings({
  config,
  open,
  showErrors,
  onToggle,
  onChange,
}: {
  config: AssetConfig;
  open: boolean;
  /** Saving was tried with a count problem: show it next to the counts. */
  showErrors: boolean;
  onToggle: () => void;
  onChange: (config: AssetConfig) => void;
}) {
  const id = useId();
  return (
    <div className="border-t border-nice-border pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-neutral-50 active:transform-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-neutral-700">Application form</span>
          <span className="mt-0.5 block text-xs text-neutral-500">{configSummary(config)}</span>
        </span>
        <svg
          className={`size-4 shrink-0 text-neutral-500 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <div id={id} className="mt-3">
          <AssetConfigEditor config={config} onChange={onChange} showErrors={showErrors} />
        </div>
      )}
    </div>
  );
}
