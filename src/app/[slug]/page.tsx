"use client";

import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AGREEMENT_CLAUSES,
  AGREEMENT_CLAUSE_COUNT,
  AGENCY_ADDRESS,
} from "@/lib/talent-agreement";
import { createClient } from "@supabase/supabase-js";
import { StatePage } from "@/components/ui/StatePage";
import { NotFoundState } from "@/components/ui/NotFoundState";
import { Skeleton } from "@/components/ui/Skeleton";
import { usePageTitle } from "@/components/ui/usePageTitle";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm, useToast } from "@/components/ui/UIProvider";
import { FormHeader } from "@/components/form/FormHeader";
import { FROM_BOARD, markArrival, noteBoardReturn, resolveBackLink, stepsBackTo, type BackLink } from "@/components/form/backLink";
import { Input, TextArea, ChoiceGroup, Checkbox } from "@/components/form/Field";
import { PhotoPicker, previewFor } from "@/components/form/PhotoPicker";
import { ReadingBox } from "@/components/form/ReadingBox";
import { ToastClearance } from "@/components/form/ToastClearance";
import { RegistrationReview } from "@/components/form/RegistrationReview";
import { useInitialCasting } from "./InitialCastingProvider";
import { startHandoff, dropStaleProfileHandoff, signOutHere, withTimeout } from "@/components/form/authHandoff";
import {
  type Issues,
  format,
  isEmail,
  isPhone,
  measurementProblem,
  withoutUnit,
  normaliseLink,
  normaliseLinkLines,
  isLink,
  nonLinkLines,
  isBsb,
  isAccountNumber,
  isTfn,
  isAbn,
} from "@/components/form/validation";
import {
  type AssetConfig,
  type FormState,
  type RegState,
  type StepContext,
  REG_PORTFOLIO_MAX,
  EMPTY_FORM,
  EMPTY_REG,
  todayIso,
  buildConfig,
  buildSteps,
  stepProblemsWith,
  withSizesTidied,
} from "@/components/form/formModel";

const INSTAGRAM_URL = "https://www.instagram.com/nicepeopleau/";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);


interface JobInfo {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  type: string;
  visibility?: string;
  asset_config: AssetConfig;
  shoot_date: string | null;
  brief_url: string | null;
  /** Registrations only: when this link was last used to register. */
  registered_at?: string;
}


// Step names, read out with the progress bar. They match each step's heading.
const STEP_TITLES: Record<string, string> = {
  welcome: "Casting details",
  about: "About you",
  measurements: "Measurements",
  digis: "Digitals",
  portfolio: "Portfolio",
  self_tape: "Self tape",
  previous_work: "Previous work",
  experience: "Experience",
  measurements_reg: "Measurements",
  experience_reg: "Experience & details",
  portfolio_reg: "Portfolio photos",
  emergency: "Emergency contact",
  payment: "Payment details",
  code_of_conduct: "Code of Conduct",
  agreement: "Talent Agreement",
};




type SavedDraft = {
  form?: Partial<FormState>;
  reg?: Partial<RegState>;
  step?: number;
  photoCount?: number;
  savedAt?: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AutofillProfile = Record<string, any>;

// Bank and tax numbers are never written to the device: a half-finished
// registration on a shared or borrowed phone mustn't leave them behind.
const PRIVATE_REG_FIELDS = ["abn", "tfn", "bank_bsb", "bank_account"] as const;
// Saved answers older than this are thrown away rather than offered back.
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function withoutPrivateFields(reg: Partial<RegState> | undefined) {
  if (!reg) return reg;
  const copy: Partial<RegState> = { ...reg };
  for (const key of PRIVATE_REG_FIELDS) delete copy[key];
  return copy;
}

/**
 * Who is signed in with Google on this form, kept for this tab only so a
 * refresh doesn't sign them out. savedDigis is everything on their profile.
 */
type ProfileSession = {
  id: string;
  email: string;
  slug: string;
  savedDigis: string[];
  found: boolean;
};
const PROFILE_SESSION_KEY = "np_profile_session";
// Most digitals kept on a saved profile.
const PROFILE_DIGI_MAX = 30;

/*
 * The form's own history entries (see "Back and Forward" in the form).
 *
 * Every step after the casting's own entry has one, at the same address:
 *   npFormStep: the step it shows
 *   npFormDepth: how many of the form's entries are under it, itself included
 *   npEdit: on a step opened with Edit from "Check your details" (and the steps
 *     Continue goes on to from there): which section, where the page was, and
 *     n, how many of these entries there are, so "Back to signing" can step off them all.
 * Each also carries the marks of the casting's entry (see carriedState).
 */
type EditMark = { step: number; section: string; y: number; n: number };
type FormEntry = { step: number | null; depth: number; edit: EditMark | null };

function readEntry(): FormEntry {
  const state = window.history.state;
  const step = state?.npFormStep;
  const depth = state?.npFormDepth;
  const edit = state?.npEdit;
  return {
    step: typeof step === "number" ? step : null,
    // The single entry the form kept before ({ npFormStep: true }) is one deep.
    depth: typeof depth === "number" ? depth : step ? 1 : 0,
    edit:
      edit && typeof edit === "object" && typeof edit.step === "number" && typeof edit.n === "number"
        ? (edit as EditMark)
        : null,
  };
}

/** Whether the tab has a page before the form: `depth` of the form's entries are under (and including) this one. */
function pageBehind(depth: number) {
  const nav = (window as { navigation?: { currentEntry?: { index: number } | null } }).navigation;
  const before = nav?.currentEntry ? nav.currentEntry.index : window.history.length - 1;
  return before > depth;
}

/** What the page's own history entries carry over from the one they're added on. */
function carriedState(): Record<string, unknown> {
  const state = window.history.state;
  return {
    ...(state?.[FROM_BOARD] ? { [FROM_BOARD]: state[FROM_BOARD] } : {}),
    ...(state?.npRegisterAgain ? { npRegisterAgain: true } : {}),
  };
}

function forgetProfileSession() {
  try {
    sessionStorage.removeItem(PROFILE_SESSION_KEY);
  } catch {}
}

/** Progress saved on this device, and details from a Google sign-in, if any. */
function readSavedProgress(slug: string): {
  draft: SavedDraft | null;
  autofill: AutofillProfile | null;
  session: ProfileSession | null;
} {
  let draft: SavedDraft | null = null;
  let autofill: AutofillProfile | null = null;
  let session: ProfileSession | null = null;
  try {
    const saved = localStorage.getItem(`np_draft_${slug}`);
    if (saved) {
      draft = JSON.parse(saved) as SavedDraft;
      const savedAt = draft.savedAt ? new Date(draft.savedAt).getTime() : NaN;
      if (Number.isFinite(savedAt) && Date.now() - savedAt > DRAFT_MAX_AGE_MS) {
        localStorage.removeItem(`np_draft_${slug}`);
        draft = null;
      } else if (draft.reg) {
        // Drafts saved before this change may still hold bank details: drop them.
        draft = { ...draft, reg: withoutPrivateFields(draft.reg) };
      }
    }
  } catch {
    localStorage.removeItem(`np_draft_${slug}`);
  }
  try {
    const raw = sessionStorage.getItem("np_autofill");
    if (raw) {
      sessionStorage.removeItem("np_autofill");
      autofill = JSON.parse(raw);
    }
  } catch {
    autofill = null;
  }
  try {
    const raw = sessionStorage.getItem(PROFILE_SESSION_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as ProfileSession;
      if (saved && saved.id && saved.slug === slug) session = saved;
    }
  } catch {
    session = null;
  }
  return { draft, autofill, session };
}

/** "earlier today", "yesterday" or "3 December". */
function whenSaved(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const days = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      86400000
  );
  if (days <= 0) return "earlier today";
  if (days === 1) return "yesterday";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "long" });
}

function GoogleIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
    </svg>
  );
}

/** What a casting asks for, in plain words, for the welcome step. */
function whatYoullNeed(config: AssetConfig): string[] {
  const items: string[] = [];
  if (config.measurements.enabled) items.push("Your measurements (rough is fine)");
  if (config.digis.enabled) {
    items.push(
      config.digis.required
        ? `${config.digis.min === config.digis.max ? config.digis.min : `${config.digis.min} to ${config.digis.max}`} digitals: recent, unedited photos of you`
        : `Up to ${config.digis.max} digitals, if you have them`
    );
  }
  if (config.portfolio.enabled) {
    items.push(config.portfolio.required ? "At least one portfolio photo" : "Portfolio photos, if you have them");
  }
  if (config.self_tape.enabled) {
    items.push(config.self_tape.required ? "A link to a self tape video" : "A self tape link, if you have one");
  }
  if (config.previous_work.enabled) {
    items.push(config.previous_work.required ? "Links to similar work you've done" : "Links to past work, if you have them");
  }
  return items;
}

type JobError = "" | "not_found" | "closed" | "server" | "network";
type JobFetchResult = { job: JobInfo | null; error: JobError };

// Only a 404 means the casting doesn't exist. A 500 or a dropped connection
// gets "Try again", so a valid link never looks dead.
async function fetchJob(slug: string): Promise<JobFetchResult> {
  try {
    const res = await fetch(`/api/jobs/${slug}`, { cache: "no-store" });
    if (res.status === 404) return { job: null, error: "not_found" };
    if (!res.ok) return { job: null, error: "server" };
    const job: JobInfo = await res.json();
    return { job, error: job.status === "closed" ? "closed" : "" };
  } catch {
    return { job: null, error: "network" };
  }
}

export default function SubmissionForm() {
  const { slug } = useParams();
  // A casting comes with the page (see initialCasting.ts), so the form can open
  // straight away. The browser still asks for it once open, which catches one
  // closed or changed in the minute since the page was made.
  const initialCasting = useInitialCasting() as JobInfo | null;
  const [job, setJob] = useState<JobInfo | null>(null);
  const [jobLoading, setJobLoading] = useState(true);
  const [jobError, setJobError] = useState<JobError>("");
  const [step, setStep] = useState(1);
  // A step opened with Edit from "Check your details" on the agreement step: Back
  // from it returns to signing, with the details open where they were (y: scroll).
  const [editing, setEditing] = useState<{ step: number; section: string; y: number } | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // What the Submit button says while sending: uploading (with a count), then saving.
  const [submitPhase, setSubmitPhase] = useState<"" | "starting" | "uploading" | "saving">("");
  const [uploadCount, setUploadCount] = useState({ done: 0, total: 0 });
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  // "Back to castings" or "Back to nicepeople.au", only when we know where the
  // visitor came from. Worked out once the casting is loaded (see backLink.ts).
  const [backLink, setBackLink] = useState<BackLink | null>(null);

  // The same tab title as the server gives ([slug]/layout.tsx): a registration
  // link never shows the person's name, and a closed casting says so.
  usePageTitle(
    !job
      ? null
      : job.type === "registration"
        ? "Registration"
        : job.status === "closed" || jobError === "closed"
          ? `${job.title} (closed)`
          : job.title
  );

  // Saved answers (and Google details) are put back once the casting has loaded,
  // so we can check them against its steps: someone who left on step 6 without
  // photos goes back to the photo step, not past it.
  const restoredRef = useRef(false);
  const hasDraftRef = useRef(false);
  const [restoredNote, setRestoredNote] = useState<
    | { kind: "draft"; when: string; photos: number; bank: boolean }
    | { kind: "profile"; found: boolean; failed: boolean; kept: boolean; photos: number; email: string }
    | null
  >(null);
  // When this device last sent an application for this casting (castings only).
  const [appliedOn, setAppliedOn] = useState<string | null>(null);
  // A registration link that's been used shows "already registered" first;
  // Register again opens the form anyway.
  const [registerAgain, setRegisterAgain] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState("");
  // Saved digitals that didn't fit this casting's limit, or were taken out:
  // shown under the grid so they can be added back.
  const [spareSavedDigis, setSpareSavedDigis] = useState<string[]>([]);
  // How updating the saved profile went after sending, for the thank-you page.
  // After sending while signed in with Google: whether their saved profile was
  // saved, and whether it was there before ("existing") or new to us ("new";
  // "unknown" when we couldn't look it up).
  const [profileUpdate, setProfileUpdate] = useState<{
    outcome: "saved" | "failed";
    profile: "new" | "existing" | "unknown";
  } | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [reg, setReg] = useState<RegState>(EMPTY_REG);
  const [savedDigiUrls, setSavedDigiUrls] = useState<string[]>([]);

  const restoreProgress = useCallback((loaded: JobInfo) => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (loaded.type !== "registration") {
      try {
        const applied = localStorage.getItem(`np_applied_${slug}`);
        if (applied) setAppliedOn(applied);
      } catch {}
    }
    const { draft, autofill, session } = readSavedProgress(String(slug));
    if (!draft && !autofill && !session) return;

    const isReg = loaded.type === "registration";
    const cfg = buildConfig(loaded.asset_config);
    const digiMax = cfg.digis?.max || 8;
    let nextForm: FormState = { ...EMPTY_FORM };
    let nextReg: RegState = { ...EMPTY_REG };
    let target = 1;
    let saved: string[] = [];
    let spare: string[] = [];
    let signedIn: ProfileSession | null = null;
    let kept = false;

    if (draft) {
      nextForm = { ...nextForm, ...draft.form };
      nextReg = { ...nextReg, ...draft.reg };
      if (draft.step && draft.step > 1) target = draft.step;
      hasDraftRef.current = true;
      // A reload, Back or Forward onto one of the form's entries shows that entry's step.
      const onEntry = readEntry().step;
      if (onEntry !== null) target = onEntry;
    }
    if (autofill) {
      const p = autofill;
      // Anything already typed on this device stays; the profile fills the gaps.
      const fill = (key: keyof FormState, fromProfile: unknown) => {
        const current = nextForm[key];
        const value = fromProfile === null || fromProfile === undefined ? "" : String(fromProfile);
        if (current && current !== EMPTY_FORM[key]) {
          if (value && value !== current) kept = true;
          return current;
        }
        return value || current;
      };
      nextForm = {
        ...nextForm,
        first_name: fill("first_name", p.first_name),
        last_name: fill("last_name", p.last_name),
        email: fill("email", p.email),
        phone: fill("phone", p.phone),
        instagram: fill("instagram", p.instagram),
        date_of_birth: fill("date_of_birth", p.date_of_birth),
        gender: fill("gender", p.gender),
        height_cm: fill("height_cm", p.height_cm),
        bust_cm: fill("bust_cm", p.bust_cm),
        waist_cm: fill("waist_cm", p.waist_cm),
        hips_cm: fill("hips_cm", p.hips_cm),
        shoe_size: fill("shoe_size", p.shoe_size),
        hair_color: fill("hair_color", p.hair_color),
        eye_color: fill("eye_color", p.eye_color),
        experience_level: fill("experience_level", p.experience_level),
        experience_notes: fill("experience_notes", p.experience_notes),
      };
      const all: string[] = Array.isArray(p.saved_digis)
        ? p.saved_digis.filter((u: unknown): u is string => typeof u === "string")
        : [];
      signedIn = {
        id: String(p.id),
        email: String(p.email || ""),
        slug: String(slug),
        savedDigis: all,
        found: Boolean(p.first_name),
      };
      // Back from Google: carry on at About you, or further on if they'd got there.
      if (target < 2) target = 2;
    } else if (session) {
      signedIn = session;
    }
    if (signedIn) {
      // Only as many saved digitals as this casting takes; the rest wait under the grid.
      saved = signedIn.savedDigis.slice(0, digiMax);
      spare = signedIn.savedDigis.slice(digiMax);
    }

    // Never open past a step that still needs something (photos aren't kept).
    const stepList = buildSteps(cfg, isReg);
    target = Math.min(target, stepList.length);
    const ctx: StepContext = { form: nextForm, reg: nextReg, config: cfg, isRegistration: isReg, digiCount: saved.length, portfolioCount: 0 };
    for (let i = 1; i < target; i++) {
      if (stepProblemsWith(stepList[i - 1], ctx)) {
        target = i;
        break;
      }
    }

    setForm(nextForm);
    setReg(nextReg);
    setSavedDigiUrls(saved);
    setStep(target);
    if (signedIn) {
      const who = signedIn;
      setProfileId(who.id);
      setSignedInEmail(who.email);
      setSpareSavedDigis(spare);
      try {
        sessionStorage.setItem(PROFILE_SESSION_KEY, JSON.stringify(who));
      } catch {}
      if (!autofill) {
        // After a refresh: only stay signed in if Google still says it's them.
        supabase.auth
          .getSession()
          .then(({ data }) => {
            if (data.session?.user.id === who.id) return;
            forgetProfileSession();
            setProfileId(null);
            setSignedInEmail("");
            setSavedDigiUrls([]);
            setSpareSavedDigis([]);
          })
          .catch(() => {});
      }
    }
    if (autofill && signedIn) {
      setRestoredNote({
        kind: "profile",
        found: signedIn.found,
        failed: Boolean(autofill.load_failed),
        kept,
        photos: saved.length,
        email: signedIn.email,
      });
    } else if (draft && (target > 1 || nextForm.first_name)) {
      setRestoredNote({
        kind: "draft",
        when: whenSaved(draft.savedAt),
        photos: draft.photoCount ?? 0,
        bank: stepList[target - 1] === "payment",
      });
    }
  }, [slug]);

  const applyJobResult = useCallback((result: JobFetchResult) => {
    setJobError(result.error);
    if (result.job) {
      setJob(result.job);
      setBackLink(resolveBackLink(String(slug), result.job.visibility));
      // A reload after "Register again": the form, not "You're already registered".
      if (window.history.state?.npRegisterAgain) setRegisterAgain(true);
      if (!result.error) restoreProgress(result.job);
    }
    setJobLoading(false);
  }, [slug, restoreProgress]);

  // With the casting already here, open the form before the first paint, on the
  // step saved on this device (which the server can't know, so its copy of the page
  // is the placeholder). Until then the placeholder stands in, as while loading.
  useLayoutEffect(() => {
    if (!initialCasting) return;
    dropStaleProfileHandoff();
    applyJobResult({ job: initialCasting, error: initialCasting.status === "closed" ? "closed" : "" });
  }, [initialCasting, applyJobResult]);

  useEffect(() => {
    dropStaleProfileHandoff();
    fetchJob(String(slug)).then((result) => {
      // Already open from the page's copy: only a fresh answer about the casting
      // (closed now, or its steps changed) changes anything, never a failed check.
      if (initialCasting && !result.job) return;
      applyJobResult(result);
    });
  }, [slug, applyJobResult, initialCasting]);

  // Opened by a tap on the board: note it on this page's history entry, so the
  // ways back to the board can step back to it (browsers without the Navigation API).
  useEffect(() => {
    markArrival();
  }, []);

  const retryJob = () => {
    setJobError("");
    setJobLoading(true);
    fetchJob(String(slug)).then(applyJobResult);
  };


  const [digiFiles, setDigiFiles] = useState<File[]>([]);
  const [portfolioFiles, setPortfolioFiles] = useState<File[]>([]);
  // Previews come straight from the photos, so they can't drift out of step.
  const digiItems = useMemo(
    () => [
      ...savedDigiUrls.map((url) => ({ key: url, src: url, tag: "Saved" })),
      ...digiFiles.map((f) => ({ key: previewFor(f), src: previewFor(f) })),
    ],
    [savedDigiUrls, digiFiles]
  );
  const portfolioItems = useMemo(
    () => portfolioFiles.map((f) => ({ key: previewFor(f), src: previewFor(f) })),
    [portfolioFiles]
  );
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [uploadedDigiUrls, setUploadedDigiUrls] = useState<string[]>([]);

  // Field-level problems, shown under each field after Continue is pressed (or
  // when a field is left with something that can't be right). Editing a field
  // clears its message.
  const [fieldErrors, setFieldErrors] = useState<Issues>({});
  const [focusInvalid, setFocusInvalid] = useState(0);
  const [previousWorkHint, setPreviousWorkHint] = useState("");
  const errFor = (key: string) => fieldErrors[key]?.message;
  const clearFieldError = (key: string) =>
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const setFieldError = (key: string, issue: Issues[string]) =>
    setFieldErrors((prev) => ({ ...prev, [key]: issue }));

  const updateReg = (field: string, value: string | boolean) => {
    setReg((prev) => ({ ...prev, [field]: value }));
    clearFieldError(field);
  };

  const isRegistration = job?.type === "registration";

  // Auto-save progress to localStorage
  const draftKey = `np_draft_${slug}`;

  // Save draft whenever form/reg/step changes (after initial load)
  useEffect(() => {
    if (submitted) {
      localStorage.removeItem(draftKey);
      return;
    }
    // Don't save on the welcome step with empty form
    if (step <= 1 && !form.first_name && !hasDraftRef.current) return;
    // Photos can't be kept on the device, but the count lets us say so on return.
    const photoCount = digiFiles.length + portfolioFiles.length;
    const draft = { form, reg: withoutPrivateFields(reg), step, photoCount, savedAt: new Date().toISOString() };
    localStorage.setItem(draftKey, JSON.stringify(draft));
  }, [form, reg, step, submitted, draftKey, digiFiles.length, portfolioFiles.length]);


  // Merge job config with defaults for backward compatibility with old jobs
  const config = useMemo(() => buildConfig(job?.asset_config), [job?.asset_config]);

  // Build dynamic steps
  const steps = useMemo(() => buildSteps(config, isRegistration), [config, isRegistration]);

  const TOTAL_STEPS = steps.length;
  const currentStepName = steps[step - 1];

  const updateForm = (field: string, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    clearFieldError(field);
  };

  const addDigiFiles = (files: File[]) => {
    const max = config.digis?.max || 8;
    const saved = savedDigiUrls.length;
    clearFieldError("digis");
    // Never more than the casting takes, however quickly photos are added.
    setDigiFiles((prev) => {
      const room = Math.max(0, max - saved - prev.length);
      return room > 0 ? [...prev, ...files.slice(0, room)] : prev;
    });
  };

  // Latest number of digitals, for Undo and the saved-photo tray (their
  // callbacks can run after later changes).
  const digiTotalRef = useRef(0);
  useEffect(() => {
    digiTotalRef.current = savedDigiUrls.length + digiFiles.length;
  }, [savedDigiUrls.length, digiFiles.length]);

  /** Puts a saved digital (back) into the grid, if there's room. */
  const addSavedDigi = (url: string, at?: number) => {
    const max = config.digis?.max || 8;
    if (digiTotalRef.current >= max) return;
    digiTotalRef.current += 1;
    clearFieldError("digis");
    setSpareSavedDigis((prev) => prev.filter((u) => u !== url));
    setSavedDigiUrls((prev) => {
      if (prev.includes(url)) return prev;
      const next = [...prev];
      next.splice(at ?? next.length, 0, url);
      return next;
    });
  };

  /** Removes a digital and returns a function that puts it back (for Undo). */
  const removeDigis = (index: number) => {
    const max = config.digis?.max || 8;
    if (index < savedDigiUrls.length) {
      // A saved digital moves to the tray under the grid, so it can come back.
      const url = savedDigiUrls[index];
      setSavedDigiUrls((prev) => prev.filter((_, i) => i !== index));
      setSpareSavedDigis((prev) => [url, ...prev.filter((u) => u !== url)]);
      return () => addSavedDigi(url, index);
    }
    const fileIndex = index - savedDigiUrls.length;
    const file = digiFiles[fileIndex];
    setDigiFiles((prev) => prev.filter((_, i) => i !== fileIndex));
    return () =>
      setDigiFiles((prev) => {
        if (prev.includes(file) || prev.length + savedDigiUrls.length >= max) return prev;
        const next = [...prev];
        next.splice(fileIndex, 0, file);
        return next;
      });
  };

  const addPortfolioFiles = (files: File[]) => {
    const max = isRegistration ? REG_PORTFOLIO_MAX : (config.portfolio?.max || 10);
    clearFieldError("portfolio");
    setPortfolioFiles((prev) => {
      const room = Math.max(0, max - prev.length);
      return room > 0 ? [...prev, ...files.slice(0, room)] : prev;
    });
  };

  /** Removes a portfolio photo and returns a function that puts it back (for Undo). */
  const removePortfolio = (index: number) => {
    const file = portfolioFiles[index];
    const max = isRegistration ? REG_PORTFOLIO_MAX : (config.portfolio?.max || 10);
    setPortfolioFiles((prev) => prev.filter((_, i) => i !== index));
    return () =>
      setPortfolioFiles((prev) => {
        if (prev.includes(file) || prev.length >= max) return prev;
        const next = [...prev];
        next.splice(index, 0, file);
        return next;
      });
  };

  /** Leaving a size field: drop a typed "cm" and say if the number can't be right. */
  const measurementBlur = (key: string) => {
    const raw = (form as Record<string, string>)[key] ?? "";
    const v = withoutUnit(key, raw);
    if (v !== raw) setForm((prev) => ({ ...prev, [key]: v }));
    const problem = measurementProblem(key, v);
    if (problem) setFieldError(key, format(problem));
  };

  /** Same for the registration-only sizes (weight in kg, inseam in cm). */
  const regMeasurementBlur = (key: "weight" | "inseam") => {
    const raw = reg[key];
    const v = withoutUnit(key, raw);
    if (v !== raw) setReg((prev) => ({ ...prev, [key]: v }));
    const problem = measurementProblem(key, v);
    if (problem) setFieldError(key, format(problem));
  };

  // Everything the step checks need, from the current answers and photos.
  const checkContext = (): StepContext => ({
    form,
    reg,
    config,
    isRegistration,
    digiCount: digiFiles.length + savedDigiUrls.length,
    portfolioCount: portfolioFiles.length,
  });

  /**
   * Takes a typed "cm" or "kg" off the sizes (Enter submits without leaving the
   * field, so blur alone isn't enough) and returns the answers to check and send.
   */
  const tidySizes = (): StepContext => {
    const tidy = withSizesTidied(form, reg);
    if (tidy.changed) {
      setForm((prev) => withSizesTidied(prev, reg).form);
      setReg((prev) => withSizesTidied(form, prev).reg);
    }
    return { ...checkContext(), form: tidy.form, reg: tidy.reg };
  };

  const getButtonLabel = () => {
    if (currentStepName === "welcome" && appliedOn) return "Apply again";
    if (currentStepName === "agreement") return "Sign and submit";
    if (step === TOTAL_STEPS) return isRegistration ? "Submit registration" : "Submit application";
    if (currentStepName === "portfolio" && portfolioFiles.length === 0) return "Skip";
    if (currentStepName === "portfolio_reg" && portfolioFiles.length === 0) return "Skip";
    if (currentStepName === "self_tape" && !config.self_tape?.required && !form.self_tape_url.trim()) return "Skip";
    if (currentStepName === "previous_work" && !config.previous_work?.required && !form.previous_work.trim()) return "Skip";
    return "Continue";
  };

  const resizeImage = (file: File, maxDim: number): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = document.createElement("img");
      // A photo that never finishes loading shouldn't hang the whole submit.
      const timer = window.setTimeout(() => reject(new Error("Photo took too long to open")), 30000);
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")!.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            window.clearTimeout(timer);
            if (blob) resolve(blob);
            else reject(new Error("Couldn't prepare photo"));
          },
          "image/jpeg",
          0.85
        );
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Couldn't open photo"));
      };
      img.src = previewFor(file);
    });
  };

  const uploadFileToStorage = async (file: File, folder: string): Promise<string | null> => {
    let resized: Blob;
    try {
      resized = await resizeImage(file, 2000);
    } catch (err) {
      console.error("Resize error:", err);
      return null;
    }
    const fileName = `${slug}/${folder}/${crypto.randomUUID()}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from("submissions")
      .upload(fileName, resized, { contentType: "image/jpeg" });

    if (uploadError) {
      console.error("Upload error:", uploadError);
      return null;
    }

    const { data: { publicUrl } } = supabase.storage.from("submissions").getPublicUrl(fileName);
    return publicUrl;
  };

  // Photos that already uploaded are remembered, so pressing Submit again after
  // a dropped connection only sends the ones that didn't make it.
  const uploadedUrlsRef = useRef(new WeakMap<File, string>());
  const uploadWithRetry = async (file: File, folder: string): Promise<string | null> => {
    const known = uploadedUrlsRef.current.get(file);
    if (known) return known;
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = await uploadFileToStorage(file, folder);
      if (url) {
        uploadedUrlsRef.current.set(file, url);
        return url;
      }
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
    return null;
  };

  const stopSubmitting = () => {
    setSubmitting(false);
    setSubmitPhase("");
    setUploadCount({ done: 0, total: 0 });
  };

  const failSubmit = (message: string) => {
    setError(message);
    stopSubmitting();
    setFocusInvalid((n) => n + 1);
  };

  // Takes the answers to send (sizes already tidied), which shadow the state of the same name.
  const handleSubmit = async ({ form, reg }: { form: FormState; reg: RegState }) => {
    const noun = isRegistration ? "registration" : "application";
    setSubmitting(true);
    setSubmitPhase("starting");
    setError("");

    try {
      // If the casting closed while they were filling it in, say so now rather
      // than after uploading every photo.
      const latest = await fetchJob(String(slug));
      if (latest.error === "closed" || latest.error === "not_found") {
        stopSubmitting();
        setJobError("closed");
        return;
      }

      const toUpload = [
        ...digiFiles.map((f) => ({ file: f, folder: "digis" })),
        ...portfolioFiles.map((f) => ({ file: f, folder: "portfolio" })),
      ];
      if (toUpload.length > 0) {
        setSubmitPhase("uploading");
        setUploadCount({ done: 0, total: toUpload.length });
      }

      // Upload all photos in parallel for speed
      const results = await Promise.all(
        toUpload.map(async ({ file, folder }) => {
          const url = await uploadWithRetry(file, folder);
          setUploadCount((c) => ({ ...c, done: c.done + 1 }));
          return url;
        })
      );

      const failed = results.filter((u) => !u).length;
      if (failed > 0) {
        const total = toUpload.length;
        const what =
          failed === total
            ? total === 1
              ? "Your photo didn't upload."
              : `None of your ${total} photos uploaded.`
            : `${failed} of ${total} photos didn't upload.`;
        failSubmit(
          `${what} Check your connection and press ${getButtonLabel()} again.` +
            (failed < total ? " Photos that did upload won't be sent twice." : "")
        );
        return;
      }

      const newDigiUrls = results.slice(0, digiFiles.length) as string[];
      const portfolioUrls = results.slice(digiFiles.length) as string[];

      // Combine saved digi URLs (from profile) with newly uploaded ones
      const allDigiUrls = [...savedDigiUrls, ...newDigiUrls];
      setUploadedDigiUrls(allDigiUrls);

      setSubmitPhase("saving");

      // Send just the data + URLs to the API (no files)
      const submitBody: Record<string, unknown> = {
        job_slug: slug,
        ...form,
        // Handles go in as typed ("@" included), only without stray spaces.
        instagram: form.instagram.trim(),
        digis: allDigiUrls,
        portfolio: portfolioUrls,
        profile_id: profileId || undefined,
      };

      if (isRegistration) {
        submitBody.registration_data = {
          address: reg.address,
          weight: reg.weight,
          pants_size: reg.pants_size,
          top_size: reg.top_size,
          hair_length: reg.hair_length,
          inseam: reg.inseam,
          languages: reg.languages,
          special_talents: reg.special_talents,
          notable_clients: reg.notable_clients,
          availability: reg.availability,
          social_tiktok: reg.social_tiktok.trim(),
          emergency_contact_name: reg.emergency_contact_name,
          emergency_contact_relationship: reg.emergency_contact_relationship,
          emergency_contact_phone: reg.emergency_contact_phone,
          abn: reg.abn,
          tfn: reg.tfn,
          bank_name: reg.bank_name,
          bank_bsb: reg.bank_bsb,
          bank_account: reg.bank_account,
          how_heard: reg.how_heard,
          code_of_conduct_agreed: reg.code_of_conduct_agreed,
          agreement_signed: reg.agreement_signed,
          agreement_signature: reg.agreement_signature,
          agreement_signed_at: new Date().toISOString(),
        };
      }

      // Submit with timeout to prevent infinite hang
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60000);

      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitBody),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      let data;
      try {
        data = await res.json();
      } catch {
        failSubmit(`Something went wrong on our side and your ${noun} may not have sent. Please try again in a moment.`);
        return;
      }

      if (res.status === 400 && data.step && steps.includes(data.step)) {
        // The server found something the form missed: take them to it.
        stopSubmitting();
        goToEarlierStep(steps.indexOf(data.step) + 1);
        if (data.field) setFieldErrors({ [data.field]: format(data.error) });
        else setError(data.error);
        setFocusInvalid((n) => n + 1);
        return;
      }

      if (res.status === 404 && data.closed) {
        stopSubmitting();
        setJobError("closed");
        return;
      }

      if (!res.ok) {
        failSubmit(data.error || `Something went wrong and your ${noun} didn't send. Please try again.`);
        return;
      }

      if (data.submission_id) setSubmissionId(data.submission_id);

      // If they're signed in, update their saved profile too, then sign out of
      // this device. The application has already been received at this point,
      // so a problem here must not show an error (it would make people send it twice).
      if (profileId) {
        let outcome: "saved" | "failed" = "failed";
        let existingProfile: { saved_digis?: unknown } | null = null;
        let lookedUp = false;
        try {
          const { data, error: lookupError } = await withTimeout(
            supabase.from("profiles").select("id, saved_digis").eq("id", profileId).maybeSingle()
          );
          if (lookupError) throw lookupError;
          existingProfile = data;
          lookedUp = true;
        } catch (lookupErr) {
          console.error("Profile lookup error:", lookupErr);
        }
        // A failed lookup isn't "no profile": don't save over one we couldn't read.
        if (lookedUp) {
          try {
            const before: string[] = Array.isArray(existingProfile?.saved_digis) ? existingProfile.saved_digis : [];
            // Keep every saved digital: this application's first, then the others.
            const keepDigis = Array.from(new Set([...allDigiUrls, ...before])).slice(0, PROFILE_DIGI_MAX);

            const { error: upsertError } = await withTimeout(
              supabase.from("profiles").upsert({
                id: profileId,
                email: form.email,
                first_name: form.first_name,
                last_name: form.last_name,
                phone: form.phone,
                instagram: form.instagram.trim(),
                date_of_birth: form.date_of_birth || null,
                gender: form.gender,
                height_cm: form.height_cm ? parseInt(form.height_cm) : null,
                bust_cm: form.bust_cm ? parseInt(form.bust_cm) : null,
                waist_cm: form.waist_cm ? parseInt(form.waist_cm) : null,
                hips_cm: form.hips_cm ? parseInt(form.hips_cm) : null,
                shoe_size: form.shoe_size,
                hair_color: form.hair_color,
                eye_color: form.eye_color,
                experience_level: form.experience_level,
                experience_notes: form.experience_notes,
                saved_digis: keepDigis,
                updated_at: new Date().toISOString(),
              })
            );
            if (upsertError) throw upsertError;
            outcome = "saved";
          } catch (profileErr) {
            console.error("Profile save error:", profileErr);
          }
        }

        // Send welcome email for first-time profile creation: whenever no saved
        // profile was found (or the lookup didn't work), even if saving this one
        // didn't, same as it always has.
        if (!existingProfile) {
          fetch("/api/welcome-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: form.email, first_name: form.first_name }),
          }).catch(() => {});
        }
        setProfileUpdate({ outcome, profile: !lookedUp ? "unknown" : existingProfile ? "existing" : "new" });
        forgetProfileSession();
        void signOutHere(supabase.auth);
      }

      if (!isRegistration) {
        try {
          localStorage.setItem(`np_applied_${slug}`, new Date().toISOString());
        } catch {}
      }
      setSubmitted(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        failSubmit(
          `This is taking longer than usual. Before you try again, check your inbox for an email from us. ` +
            `If it's there, we have your ${noun}.`
        );
      } else {
        failSubmit(`We couldn't send your ${noun}. Check your connection and try again. Your answers are still here.`);
      }
    }
  };

  // While sending, or with photos added that a reload would lose, ask before
  // the tab is closed or reloaded.
  const photosAdded = digiFiles.length + portfolioFiles.length > 0;
  // Set once the person has chosen to leave (or there was nothing to lose), so
  // nothing on the way out asks again or steps the form back.
  const leavingRef = useRef(false);
  // Set once a step back to the board has started: a second tap (a double click)
  // before it lands would step back again, past the board.
  const steppingBackRef = useRef(false);
  useEffect(() => {
    // Back to this page from the browser's memory: it's open again.
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      leavingRef.current = false;
      steppingBackRef.current = false;
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  useEffect(() => {
    if (submitted || (!submitting && !photosAdded)) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (leavingRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [submitting, photosAdded, submitted]);

  // Google sign-in fills in details (and saved digitals) from a past application.
  // When "Register again" opened the form: its button sits where Google's now is, so the
  // second click of a double click isn't a sign-in.
  const againOpenedAtRef = useRef(-Infinity);
  const signInWithGoogle = () => {
    if (performance.now() - againOpenedAtRef.current < 600) return;
    startHandoff({ action: "autofill", slug: String(slug), title: job?.title });
    supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  };
  // "Sign in with Google" are the words the welcome email tells people to look for.
  const googleLabel = `${isRegistration ? "Been here before?" : "Applied before?"} Sign in with Google`;

  const LEAVE_WITH_PHOTOS = {
    title: "Leave this page?",
    body: "Your answers are saved on this device, but you'll need to add your photos again.",
    confirmLabel: "Leave",
  };
  /**
   * Goes to `href`: a step back when it's the board right behind this page (the same
   * board, at the same scroll), else as a new page.
   */
  const leaveTo = (href: string) => {
    if (steppingBackRef.current) return;
    leavingRef.current = true;
    if (href.startsWith("/castings")) noteBoardReturn();
    const steps = stepsBackTo(href);
    if (steps) {
      steppingBackRef.current = true;
      const from = window.location.href;
      window.history.go(-steps);
      // Should the browser not move (an out-of-date mark), open it instead.
      window.setTimeout(() => {
        if (window.location.href === from) router.push(href);
      }, 600);
      return;
    }
    if (href.startsWith("/")) router.push(href);
    else window.location.assign(href);
  };

  // Same for the logo and back links inside the page: ask first if leaving now would
  // lose something, and go back to the board rather than open it again.
  const guardLeave = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    // A new tab loses nothing here.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = e.currentTarget.getAttribute("href") || "/castings";
    const ask = !submitted && (submitting || photosAdded);
    if (!ask && !stepsBackTo(href)) {
      if (href.startsWith("/castings")) noteBoardReturn();
      return;
    }
    e.preventDefault();
    if (ask) {
      const ok = await confirm(
        submitting
          ? {
              title: "Leave before it's sent?",
              body: `Your ${isRegistration ? "registration" : "application"} is still sending. If you leave now it may not reach us.`,
              confirmLabel: "Leave",
              danger: true,
            }
          : LEAVE_WITH_PHOTOS
      );
      if (!ok) {
        catchUpWithEntry();
        return;
      }
    }
    leaveTo(href);
  };

  // ---------- Moving between steps ----------
  //
  // Every step change goes through changeStep, so an old error never follows the
  // person onto the next step. Each new step opens at the top with focus on its
  // heading, so the title and instructions are never hidden under the header and
  // keyboard and screen reader users carry on from the right place.
  const stepRef = useRef<HTMLDivElement>(null);
  const [navButtons, setNavButtons] = useState<HTMLDivElement | null>(null);
  const shownStepRef = useRef(step);
  const changeStep = useCallback((next: number) => {
    setError("");
    setFieldErrors({});
    setPreviousWorkHint("");
    setRestoredNote(null);
    setEditing((e) => (e && next < e.step ? null : e));
    setStep(next);
  }, [setPreviousWorkHint, setRestoredNote]);

  // Back on the agreement step from a step opened with Edit: where they were.
  const reviewReturnRef = useRef<{ section: string; y: number } | null>(null);

  useEffect(() => {
    if (shownStepRef.current === step) return;
    shownStepRef.current = step;
    const back = reviewReturnRef.current;
    reviewReturnRef.current = null;
    const edit = back && stepRef.current?.querySelector<HTMLElement>(`[data-edit-step="${back.section}"]`);
    if (back && edit) {
      // The details are still open: put the page where it was, with focus on that Edit.
      window.scrollTo({ top: back.y });
      edit.focus({ preventScroll: true });
      const r = edit.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight) edit.scrollIntoView({ block: "center" });
      return;
    }
    window.scrollTo({ top: 0 });
    const heading = stepRef.current?.querySelector<HTMLElement>("h1, h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [step]);

  // After a failed Continue, take the person to the first thing to fix.
  useEffect(() => {
    if (!focusInvalid) return;
    const root = stepRef.current;
    if (!root) return;
    const target = Array.from(
      root.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
    ).find((el) => el.matches("input, textarea, select, button"));
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
      return;
    }
    // No single field to fix (photos that didn't upload, a step-level note):
    // move focus to the message, so keyboard and screen reader users land on it
    // rather than on the page itself.
    const message = document.getElementById("form-error");
    if (message) {
      message.focus({ preventScroll: true });
      message.scrollIntoView({ block: "center" });
    }
  }, [focusInvalid]);

  // ---------- Back and Forward ----------
  //
  // Every step has a history entry of its own, at this same address (see readEntry).
  // Continue and Edit add the next one as they move on, and the first step gets one too,
  // above the casting's own entry, when the person moves on from it. So Back, swiping
  // back and Android's Back step between entries that are already there: one step per
  // press however quickly the presses come (after Edit, back to signing), and Forward
  // goes to the step after. The form never adds an entry in answer to Back or Forward:
  // Chrome treats an entry added without a tap since then as unwanted, and its Back
  // button would skip every page of the site.
  //
  // Back from the first step onto the casting's own entry is leaving the form: it carries
  // straight on to the page before, or with photos added asks "Leave this page?" first.
  const pathRef = useRef("");
  useEffect(() => {
    pathRef.current = window.location.pathname;
  }, []);
  /** How many of the form's entries are under (and including) the one it's on. */
  const depthRef = useRef(0);
  /** The Edit mark of the entry it's on (see readEntry). */
  const markRef = useRef<EditMark | null>(null);
  /** Steps through history the form takes itself, oldest first: where each lands, then what. */
  const quietRef = useRef<{ depth: number; then?: (landed: boolean) => void }[]>([]);
  const quietTimerRef = useRef<number | undefined>(undefined);
  /** When the page's own Back was last pressed: a double tap is one step. */
  const backAtRef = useRef(-Infinity);
  const liveRef = useRef({
    step,
    total: TOTAL_STEPS,
    submitting,
    submitted,
    editedStep: 0,
    photos: false,
    open: false,
    loading: true,
    again: false,
  });
  // The latest "Back to signing" and step check, for Back and Forward.
  const backToSigningRef = useRef<(popped: number, poppedMark: EditMark) => boolean>(() => false);
  const firstProblemRef = useRef<
    (from: number, to: number) => { at: number; problem: { issues: Issues; message: string } } | null
  >(() => null);

  // A used registration link shows "You're already registered" first. The form
  // behind it isn't open yet, even if a saved draft put it on a later step, so
  // Back must leave that page straight away.
  const showRegistered = isRegistration && !!job?.registered_at && !submitted && !registerAgain;
  const formIsOpen = !!job && !jobError && !submitted && !showRegistered;
  useEffect(() => {
    liveRef.current = {
      step,
      total: TOTAL_STEPS,
      submitting,
      submitted,
      editedStep: editing?.step ?? 0,
      photos: photosAdded,
      open: formIsOpen,
      loading: jobLoading,
      again: registerAgain,
    };
  }, [step, TOTAL_STEPS, submitting, submitted, editing, photosAdded, formIsOpen, jobLoading, registerAgain]);

  const showProblems = useCallback((p: { issues: Issues; message: string }) => {
    setFieldErrors(p.issues);
    setError(p.message);
    setFocusInvalid((n) => n + 1);
  }, []);

  /** Moves on to step `next` on an entry of its own. */
  const pushEntry = useCallback((next: number, edit: EditMark | null = null) => {
    const depth = depthRef.current + 1;
    try {
      window.history.pushState(
        { ...carriedState(), npFormStep: next, npFormDepth: depth, ...(edit ? { npEdit: edit } : {}) },
        ""
      );
      depthRef.current = depth;
      markRef.current = edit;
    } catch {
      // Safari refuses a burst of history calls: the step still changes, without an entry.
    }
  }, []);

  /** An entry for each step up to `upTo`, as if Continue had got there. */
  const buildEntries = useCallback(
    (upTo: number) => {
      for (let s = 1; s <= upTo; s++) pushEntry(s);
    },
    [pushEntry]
  );

  /** The entry it's on becomes step `shown`'s. */
  const replaceEntry = useCallback((shown: number, edit: EditMark | null) => {
    const depth = depthRef.current;
    if (!depth) return;
    try {
      const state: Record<string, unknown> = { ...window.history.state, npFormStep: shown, npFormDepth: depth };
      if (edit) state.npEdit = edit;
      else delete state.npEdit;
      window.history.replaceState(state, "");
      markRef.current = edit;
    } catch {
      // Back then shows the step the entry had.
    }
  }, []);

  /** Steps `delta` entries without the form reacting when it lands there, then `then`. */
  const quietGo = useCallback((delta: number, then?: (landed: boolean) => void) => {
    if (!delta) {
      then?.(true);
      return;
    }
    depthRef.current += delta;
    quietRef.current.push({ depth: depthRef.current, then });
    window.clearTimeout(quietTimerRef.current);
    // A step the browser never takes mustn't hold up the next real one.
    quietTimerRef.current = window.setTimeout(() => {
      const waiting = quietRef.current.splice(0);
      depthRef.current = readEntry().depth;
      for (const q of waiting) q.then?.(false);
    }, 1000);
    window.history.go(delta);
  }, []);

  /** Shows the step an entry has (Back or Forward landed on it). */
  const showEntry = useCallback(
    (shown: number, edit: EditMark | null) => {
      changeStep(shown);
      setEditing(edit && { step: edit.step, section: edit.section, y: edit.y });
      markRef.current = edit;
      // Straight away, for a Back that comes before the page has caught up.
      liveRef.current = { ...liveRef.current, step: shown, editedStep: edit?.step ?? 0 };
    },
    [changeStep]
  );

  /**
   * After one of the page's questions closes: back in step with the entry it's really on.
   * While a question is open, Back is the question's to handle and the form doesn't hear
   * of it. Presses that come together can take it below the entry it was asked on, and the
   * question's own entry then takes the place of the form's ones above. Without catching
   * up, the next Continue would build on entries that are gone, and Back from the step
   * after would go nowhere.
   */
  const catchUpWithEntry = useCallback(() => {
    if (quietRef.current.length || window.location.pathname !== pathRef.current) return;
    const here = readEntry();
    depthRef.current = here.depth;
    markRef.current = here.edit;
    const live = liveRef.current;
    if (leavingRef.current || !live.open || live.submitting) return;
    // The casting's own entry is the first step's, unless the form opened further on and
    // its entries wait for the first tap.
    if (here.step === null && entriesWaitRef.current) return;
    const shown = Math.max(1, Math.min(here.step ?? 1, live.total));
    if (shown !== live.step) showEntry(shown, here.edit);
  }, [showEntry]);

  // Back from the first step with photos added: the same question as the links on the
  // page. It's asked on the first step's own entry, so staying needs no new entry and
  // the next Back asks again. `to`: the page Back was headed for, when that's known.
  const askingRef = useRef(false);
  const askBeforeLeavingRef = useRef<(to?: string) => Promise<void>>(async () => {});
  useEffect(() => {
    askBeforeLeavingRef.current = async (to) => {
      if (askingRef.current) return;
      askingRef.current = true;
      const ok = await confirm(LEAVE_WITH_PHOTOS);
      askingRef.current = false;
      if (!ok) {
        catchUpWithEntry();
        return;
      }
      leavingRef.current = true;
      // (Leaving: only the count, for the step back below.)
      catchUpWithEntry();
      const from = window.location.href;
      const nav = (window as { navigation?: { traverseTo?: (key: string) => unknown } }).navigation;
      if (to && nav?.traverseTo) {
        try {
          nav.traverseTo(to);
        } catch {
          window.history.go(-(depthRef.current + 1));
        }
      } else {
        // Past the casting's own entry too: the page before.
        window.history.go(-(depthRef.current + 1));
      }
      // Nothing behind after all (an old browser counted wrong): go where the link at the top goes.
      window.setTimeout(() => {
        if (window.location.href === from) leaveTo(backLink?.href ?? "/castings");
      }, 600);
    };
  });

  /** Back from the first step onto the casting's own entry. */
  const leaveFirstStep = useCallback(() => {
    const live = liveRef.current;
    if (live.step !== 1) showEntry(1, null);
    if (live.photos && !live.again && pageBehind(0)) {
      // (Should the browser drop that step, the question comes up here instead.)
      quietGo(1, () => {
        if (window.location.pathname === pathRef.current) void askBeforeLeavingRef.current();
      });
      return;
    }
    // Nothing to lose: on to the page before in the same press (after "Register again",
    // to "You're already registered"). With nothing before it (a new tab) the first step stays.
    if (live.again || pageBehind(0)) window.history.back();
  }, [quietGo, showEntry]);

  useEffect(() => {
    const onPopState = () => {
      // Leaving, or on another page already (Next.js takes it from here).
      if (leavingRef.current || window.location.pathname !== pathRef.current) return;
      const entry = readEntry();
      const fromMark = markRef.current;
      markRef.current = entry.edit;
      const waiting = quietRef.current[0];
      if (waiting && waiting.depth === entry.depth) {
        quietRef.current.shift();
        if (!quietRef.current.length) window.clearTimeout(quietTimerRef.current);
        waiting.then?.(true);
        return;
      }
      if (waiting) {
        // A Back or Forward of their own got there first: ours won't land as planned.
        quietRef.current = [];
        window.clearTimeout(quietTimerRef.current);
      }
      const from = depthRef.current;
      depthRef.current = entry.depth;
      const live = liveRef.current;
      // From "Register again" back to "You're already registered": that page's own listener.
      if (live.again && !window.history.state?.npRegisterAgain) return;
      if (!live.open) {
        // No form showing (the thank-you page): Forward onto its old entries steps straight back off them.
        if (entry.depth > 0 && !live.loading) quietGo(-entry.depth);
        return;
      }
      if (live.submitting) {
        // Not while it's sending: back onto the step's entry.
        quietGo(from - entry.depth);
        return;
      }
      const back = entry.depth < from;
      if (back && fromMark && !entry.edit && live.editedStep) {
        // Back from a step opened with Edit: signing again, unless something needs fixing first.
        backToSigningRef.current(from - entry.depth, fromMark);
        return;
      }
      if (entry.step === null) {
        if (back) leaveFirstStep();
        return;
      }
      const shown = Math.max(1, Math.min(entry.step, live.total));
      if (!back && shown === live.step && !entry.edit) {
        // Forward onto the first step's own entry: on to the step after it.
        window.history.forward();
        return;
      }
      if (!back && shown > live.step) {
        // Forward only past steps that are done; otherwise back to the one that isn't.
        const found = firstProblemRef.current(live.step, shown);
        if (found) {
          quietGo(from + (found.at - live.step) - entry.depth);
          if (found.at !== live.step) showEntry(found.at, null);
          showProblems(found.problem);
          return;
        }
      }
      if (back && shown === 1 && !entry.edit && !pageBehind(entry.depth)) {
        // Nothing before the form (it opened in a new tab): the first step goes back onto the
        // casting's own entry, so the next Back leaves rather than doing nothing.
        quietGo(-entry.depth);
      }
      showEntry(shown, entry.edit);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [quietGo, showEntry, leaveFirstStep, showProblems]);

  // With photos added, a Back that would leave the form in one go (pressed again before the
  // page caught up, or picked further back from the Back button's list) stops to ask first,
  // in browsers that let the page hold it (the Navigation API). Only Chrome and the like:
  // Safari's (26.2) sends the next Back somewhere else after one is held.
  useEffect(() => {
    type Traverse = Event & { navigationType?: string; cancelable: boolean; destination?: { url?: string; key?: string } };
    const nav = (window as { navigation?: EventTarget }).navigation;
    if (!nav?.addEventListener || !("userAgentData" in navigator)) return;
    const onNavigate = (event: Event) => {
      const e = event as Traverse;
      if (e.navigationType !== "traverse" || !e.cancelable || leavingRef.current) return;
      const live = liveRef.current;
      if (!live.open || !live.photos || live.again || live.submitting) return;
      let to: URL;
      try {
        to = new URL(e.destination?.url || "");
      } catch {
        return;
      }
      // Between the form's own steps (and its questions): not leaving.
      if (to.origin === window.location.origin && to.pathname === pathRef.current) return;
      e.preventDefault();
      // Already on its way to asking (the first step's entry is still to come back to).
      if (quietRef.current.length) return;
      void askBeforeLeavingRef.current(e.destination?.key);
    };
    nav.addEventListener("navigate", onNavigate);
    return () => nav.removeEventListener("navigate", onNavigate);
  }, []);

  // Steps the form was taking itself end with it.
  useEffect(
    () => () => {
      window.clearTimeout(quietTimerRef.current);
      quietRef.current = [];
    },
    []
  );

  // "Register again" gets its own history entry, so Back (and "← Back" on the
  // welcome step) returns to "You're already registered", and Forward reopens the form.
  const openRegisterAgain = () => {
    // Only one entry for it, even from a double click.
    if (!window.history.state?.npRegisterAgain) window.history.pushState({ ...carriedState(), npRegisterAgain: true }, "");
    againOpenedAtRef.current = performance.now();
    depthRef.current = 0;
    setRegisterAgain(true);
  };
  // Set while that Back is on its way: a second tap (a double click) would leave the page.
  const closingAgainRef = useRef(false);
  const closeRegisterAgain = () => {
    if (!window.history.state?.npRegisterAgain) {
      setRegisterAgain(false);
      return;
    }
    if (closingAgainRef.current) return;
    closingAgainRef.current = true;
    // Off the form's entries and the one "Register again" added.
    window.history.go(-(readEntry().depth + 1));
  };
  useEffect(() => {
    const onPopState = () => {
      closingAgainRef.current = false;
      if (leavingRef.current) return;
      const again = !!window.history.state?.npRegisterAgain;
      const live = liveRef.current;
      if (live.submitted) {
        // Back from the thank-you page onto the entry before "Register again":
        // the same page, so carry on back rather than spend the press on nothing.
        if (live.again && !again) window.history.back();
        return;
      }
      if (again !== live.again) setRegisterAgain(again);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // The steps share one address, so when Back moves between them the browser would put
  // back whatever scroll that history entry last had (often partway down another step).
  // While the form is open each step decides instead: the top, or where the person was.
  useEffect(() => {
    if (!formIsOpen) return;
    window.history.scrollRestoration = "manual";
    return () => {
      // Whichever entry is current by now (the board after leaving): the browser's
      // own handling again. Not whatever it was when the form opened: on an entry the
      // form had already marked (after Forward or a reload) that's "manual" too, and the
      // board would then open at the top on every later Back.
      window.history.scrollRestoration = "auto";
    };
  }, [formIsOpen]);

  // When the form opens (or opens again, after "Register again"), its entries match the
  // step it opens on: one for each step up to it, as if Continue had got it there.
  // Opening further on than the first step (the step saved on this device), those wait
  // for the first tap or key on the page: the browser keeps entries added before then
  // out of its Back button's way, and until then Back can only mean leaving anyway.
  const formOpenedRef = useRef(false);
  const entriesWaitRef = useRef(false);
  useEffect(() => {
    if (!formIsOpen) {
      formOpenedRef.current = false;
      entriesWaitRef.current = false;
      return;
    }
    if (formOpenedRef.current) return;
    formOpenedRef.current = true;
    const here = readEntry();
    depthRef.current = here.depth;
    markRef.current = null;
    if (here.step === null) {
      if (here.depth === 0) {
        entriesWaitRef.current = step > 1;
      } else if (step === 1) {
        // The single entry the form used to keep, with nothing to keep it for now.
        quietGo(-here.depth);
      } else {
        replaceEntry(step, null);
      }
      return;
    }
    if (here.edit && here.step === step) {
      // Reloaded on a step opened with Edit: still a way straight back to signing.
      markRef.current = here.edit;
      setEditing({ step: here.edit.step, section: here.edit.section, y: here.edit.y });
      return;
    }
    if (here.step === step && !here.edit) return;
    if (!here.edit && here.depth === here.step && step < here.step) {
      // An earlier step after a reload (photos aren't kept): onto its own entry.
      quietGo(step - here.step);
      return;
    }
    replaceEntry(step, null);
  }, [formIsOpen, step, replaceEntry, quietGo]);

  useEffect(() => {
    const onFirstUse = () => {
      if (!entriesWaitRef.current) return;
      entriesWaitRef.current = false;
      const live = liveRef.current;
      if (live.open && !live.submitting && live.step > 1 && depthRef.current === 0 && !quietRef.current.length) {
        buildEntries(live.step);
      }
    };
    // Capture: before the tap itself does anything (Back, Continue) with them.
    window.addEventListener("click", onFirstUse, true);
    window.addEventListener("keydown", onFirstUse, true);
    return () => {
      window.removeEventListener("click", onFirstUse, true);
      window.removeEventListener("keydown", onFirstUse, true);
    };
  }, [buildEntries]);

  // Once the application is sent, start the thank-you page at the top.
  useEffect(() => {
    if (submitted) {
      window.scrollTo({ top: 0 });
      document.getElementById("main")?.focus({ preventScroll: true });
    }
  }, [submitted]);

  // On any page other than the form (thank-you, closed, already registered, not
  // found, couldn't load), step back off the form's entries so Back leaves normally.
  // A reload mid-form that lands on one of these pages is still on the entries the
  // form added last time: off those too, or the first Backs would do nothing.
  useEffect(() => {
    if (jobLoading || formIsOpen || quietRef.current.length) return;
    const depth = readEntry().depth;
    if (!depth) return;
    depthRef.current = depth;
    quietGo(-depth);
  }, [jobLoading, formIsOpen, quietGo]);

  /** Back onto the casting's own entry from further on (Start over, Not you?), so Back leaves. */
  const backToCastingEntry = () => {
    const depth = readEntry().depth;
    if (!depth || quietRef.current.length) return;
    depthRef.current = depth;
    quietGo(-depth);
  };

  /** An earlier step without Back (Submit found something to fix there): onto that step's own entry. */
  const goToEarlierStep = (to: number) => {
    const here = readEntry();
    changeStep(to);
    // On a plain run of the form's entries, the one for `to` is a few under this one.
    if (!here.edit && here.step === step && here.depth === here.step && !quietRef.current.length) {
      quietGo(to - step);
    }
  };

  const goBack = () => {
    const now = performance.now();
    if (now - backAtRef.current < 300) return;
    backAtRef.current = now;
    if (backIsToSigning) {
      backToSigning();
      return;
    }
    const here = readEntry();
    const previousIsUnder = here.edit ? here.edit.n > 1 : here.depth === here.step && here.depth > 1;
    if (here.step === step && previousIsUnder && !quietRef.current.length) {
      // The step before has its own entry right under this one: the same as the browser's Back.
      window.history.back();
      return;
    }
    changeStep(step - 1);
  };

  // "Start over" from the welcome-back note: clear what's saved on this device.
  const startOver = async () => {
    const ok = await confirm({
      title: "Start over?",
      body: "This clears the answers saved on this device.",
      confirmLabel: "Start over",
      danger: true,
    });
    if (!ok) {
      catchUpWithEntry();
      return;
    }
    localStorage.removeItem(draftKey);
    hasDraftRef.current = false;
    setForm(EMPTY_FORM);
    setReg(EMPTY_REG);
    setDigiFiles([]);
    setPortfolioFiles([]);
    changeStep(1);
    backToCastingEntry();
  };

  // "Not you?": sign out of Google on this device and clear the form, so
  // someone else can fill it in without seeing or saving over these details.
  const notYou = async () => {
    const ok = await confirm({
      title: "Sign out?",
      body: `This signs ${signedInEmail || "you"} out and clears the form on this device.`,
      confirmLabel: "Sign out",
    });
    if (!ok) {
      catchUpWithEntry();
      return;
    }
    await signOutHere(supabase.auth);
    forgetProfileSession();
    localStorage.removeItem(draftKey);
    hasDraftRef.current = false;
    setProfileId(null);
    setSignedInEmail("");
    setSavedDigiUrls([]);
    setSpareSavedDigis([]);
    setForm(EMPTY_FORM);
    setReg(EMPTY_REG);
    setDigiFiles([]);
    setPortfolioFiles([]);
    changeStep(1);
    // Back to the welcome step: Back should now leave the form, not do nothing.
    backToCastingEntry();
    toast("Signed out. The form is empty again.");
  };

  // Edit from "Check your details" on the agreement step: open that step, and
  // offer a way straight back to signing instead of Continue through every step.
  // Back from the step it opened goes there too.
  const returnToSigning = editing !== null;
  const backIsToSigning = editing !== null && step === editing.step;
  const editFromReview = (name: string) => {
    const i = steps.indexOf(name);
    if (i < 0) return;
    const mark: EditMark = { step: i + 1, section: name, y: window.scrollY, n: 1 };
    setEditing({ step: mark.step, section: name, y: mark.y });
    pushEntry(mark.step, mark);
    changeStep(mark.step);
  };
  /**
   * Returns false when something needs fixing first (it's shown on its step).
   * popped: how many entries the browser's Back has already gone, from the step opened
   * with Edit (whose mark is poppedMark).
   */
  const backToSigning = (popped = 0, poppedMark: EditMark | null = null) => {
    const ctx = tidySizes();
    const mark = popped ? poppedMark : markRef.current;
    for (let i = step - 1; i < steps.length - 1; i++) {
      const p = stepProblemsWith(steps[i], ctx);
      if (!p) continue;
      const at = i + 1;
      if (popped) {
        // Back onto the step's own entry, still there to come back to.
        quietGo(popped, (landed) => {
          if (landed && at !== step && mark) replaceEntry(at, mark);
        });
      } else if (at !== step && mark) {
        pushEntry(at, { ...mark, n: mark.n + 1 });
      }
      if (at !== step) changeStep(at);
      showProblems(p);
      return false;
    }
    reviewReturnRef.current = editing && { section: editing.section, y: editing.y };
    setEditing(null);
    changeStep(TOTAL_STEPS);
    markRef.current = null;
    liveRef.current = { ...liveRef.current, step: TOTAL_STEPS, editedStep: 0 };
    // Off the entries Edit added, onto signing's own.
    if (!popped && mark && readEntry().edit) quietGo(-mark.n);
    return true;
  };
  useEffect(() => {
    backToSigningRef.current = backToSigning;
    firstProblemRef.current = (from, to) => {
      const ctx = tidySizes();
      for (let i = from - 1; i < to - 1; i++) {
        const problem = stepProblemsWith(steps[i], ctx);
        if (problem) return { at: i + 1, problem };
      }
      return null;
    };
  });

  // Continue (button or Enter) checks the step and either moves on or shows
  // what to fix. Submit checks every step first and opens the first one with
  // something missing.
  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    const ctx = tidySizes();
    if (step < TOTAL_STEPS) {
      const p = stepProblemsWith(currentStepName, ctx);
      if (p) return showProblems(p);
      const next = step + 1;
      const mark = markRef.current;
      if (next === TOTAL_STEPS && editing) {
        // On to signing from a step opened with Edit: off the entries Edit added, onto signing's own.
        setEditing(null);
        changeStep(next);
        if (mark && readEntry().edit) quietGo(-mark.n);
        return;
      }
      // Moving on from the first step: it gets an entry of its own first, for Back to stop at
      // (and so does each step before this one, when the form opened further on).
      if (depthRef.current === 0) buildEntries(step);
      pushEntry(next, editing && mark ? { ...mark, n: mark.n + 1 } : null);
      changeStep(next);
      return;
    }
    for (let i = 0; i < steps.length; i++) {
      const p = stepProblemsWith(steps[i], ctx);
      if (p) {
        if (i + 1 !== step) goToEarlierStep(i + 1);
        return showProblems(p);
      }
    }
    handleSubmit({ form: ctx.form, reg: ctx.reg });
  };

  if (jobLoading) {
    // The real header and a page-shaped placeholder, so nothing jumps when the casting arrives.
    return (
      <div className="min-h-screen bg-white">
        <FormHeader step={0} total={0} />
        <main id="main" aria-busy="true" className="max-w-lg mx-auto px-6 py-8">
          <p role="status" className="sr-only">Loading the casting</p>
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="mt-5 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-11/12" />
          <Skeleton className="mt-2 h-4 w-2/3" />
          <Skeleton className="mt-10 h-11 w-full rounded-full" />
        </main>
      </div>
    );
  }

  if (jobError === "not_found") {
    return <NotFoundState />;
  }

  if (jobError === "server" || jobError === "network" || !job) {
    return (
      <StatePage
        title="We couldn't load this casting"
        message={
          jobError === "network"
            ? "Check your connection and try again."
            : "Something went wrong on our side. Please try again in a moment."
        }
        primary={{ label: "Try again", onClick: retryJob }}
        secondary={{ label: "See open castings", href: "/castings" }}
      />
    );
  }

  if (jobError === "closed") {
    return (
      <StatePage
        title={job.type === "registration" ? "Registration closed" : "Applications closed"}
        message={
          job.type === "registration"
            ? "This registration link is no longer active."
            : (
                <>
                  <span className="wrap-anywhere">{job.title}</span> is no longer taking applications. We post new
                  castings on Instagram first.
                </>
              )
        }
        primary={{ label: "See open castings", href: "/castings" }}
        secondary={{ label: "Follow @nicepeopleau", href: INSTAGRAM_URL }}
      />
    );
  }

  // Offered after sending, when the person isn't signed in: keep these details
  // (and digitals) with a Google sign-in so the next form fills itself in.
  const saveProfileOffer = !profileId && (
    <div className="mx-auto mt-4 w-full max-w-xs border-t border-nice-border pt-8 sm:max-w-sm">
      <p className="text-neutral-500 text-xs mb-3">
        {isRegistration
          ? "Save your details with Google and casting forms will fill themselves in when you apply."
          : "Save your details and digitals with Google, and next time the form fills itself in."}{" "}
        We only use Google to sign you in. To have your saved details deleted, email{" "}
        <a href="mailto:info@nicepeople.au" className="underline underline-offset-2 hover:text-nice-black">
          info@nicepeople.au
        </a>
        .
      </p>
      <button
        type="button"
        onClick={() => {
          startHandoff({
            action: "save_profile",
            slug: String(slug),
            title: job.title,
            profileData: { ...form, digis: uploadedDigiUrls },
            submissionId,
          });
          supabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: `${window.location.origin}/auth/callback` },
          });
        }}
        className="btn btn-secondary btn-lg w-full text-neutral-700"
      >
        <GoogleIcon />
        Save profile with Google
      </button>
    </div>
  );

  if (showRegistered && job.registered_at) {
    const signedOn = new Date(job.registered_at).toLocaleDateString("en-AU", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    return (
      <StatePage
        title="You're already registered"
        message={`You signed your agreement with us on ${signedOn}. There's nothing more to do.`}
        logoHref="https://nicepeople.au"
        onLogoClick={guardLeave}
        primary={{ label: "Visit nicepeople.au", href: "https://nicepeople.au" }}
        secondary={{ label: "Register again", onClick: openRegisterAgain }}
      >
        <p>
          Need to change your details? Email{" "}
          <a href="mailto:info@nicepeople.au" className="underline underline-offset-2 hover:text-nice-black">
            info@nicepeople.au
          </a>
          .
        </p>
      </StatePage>
    );
  }

  const profileUpdateLine = profileUpdate && (
    <p className="mx-auto mt-4 max-w-xs sm:max-w-sm">
      {profileUpdate.outcome === "saved"
        ? profileUpdate.profile === "new"
          ? "Your profile is saved too. Next time, sign in with Google and the form fills itself in."
          : "Your saved profile was updated too."
        : profileUpdate.profile === "existing"
          ? `We couldn't update your saved profile this time. Your ${isRegistration ? "registration" : "application"} was still sent.`
          : `We couldn't save your profile this time. Your ${isRegistration ? "registration" : "application"} was still sent.`}
    </p>
  );

  if (submitted && !isRegistration) {
    const moreHref = backLink?.href.startsWith("/") ? backLink.href : "/castings";
    return (
      <StatePage
        title="Thanks for applying"
        message={
          <>
            We&apos;ve received your application for <span className="wrap-anywhere">{job.title}</span>. If
            you&apos;re selected, we&apos;ll be in touch by
            email or Instagram.
          </>
        }
        logoHref={moreHref}
        onLogoClick={guardLeave}
        primary={{
          label: "See other castings",
          href: moreHref,
          // Back to the board they came from, at the same place, when it's right behind.
          onClick: (e?: React.MouseEvent) => {
            if (!e || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            if (!stepsBackTo(moreHref)) return;
            e.preventDefault();
            leaveTo(moreHref);
          },
        }}
        secondary={{ label: "Follow @nicepeopleau", href: INSTAGRAM_URL }}
      >
        {profileUpdateLine}
        {saveProfileOffer}
      </StatePage>
    );
  }

  if (submitted) {
    return (
      <StatePage
        title="Registration complete"
        message="Welcome to Nice People. We've received your registration and your signed agreement."
        logoHref="https://nicepeople.au"
        primary={{ label: "Visit nicepeople.au", href: "https://nicepeople.au" }}
        secondary={{ label: "Follow @nicepeopleau", href: INSTAGRAM_URL }}
      >
        <div className="mx-auto w-full max-w-xs rounded-lg bg-nice-gray p-4 text-left sm:max-w-sm">
          <p className="text-xs font-medium text-neutral-600 mb-2">What happens next</p>
          <ul className="space-y-1.5 text-sm text-neutral-600">
            {[
              `A copy of your signed agreement is on its way to ${form.email}.`,
              "We'll add you to our talent WhatsApp group.",
              "We'll set up your profile on nicepeople.au.",
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden="true">•</span>
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </div>
        {profileUpdateLine}
        {saveProfileOffer}
      </StatePage>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <FormHeader
        step={step}
        total={TOTAL_STEPS}
        stepName={STEP_TITLES[currentStepName]}
        // Registration links are private: the logo goes to nicepeople.au, as it
        // does on the registered and finished pages, not to the castings board.
        logoHref={isRegistration ? "https://nicepeople.au" : backLink?.href.startsWith("/") ? backLink.href : "/castings"}
        logoLabel={isRegistration ? "Nice People: visit nicepeople.au" : undefined}
        onLogoClick={guardLeave}
      />

      {/* Form */}
      <main id="main" className="max-w-lg mx-auto px-6 py-8">
        <form noValidate onSubmit={onFormSubmit}>
        <fieldset disabled={submitting} className="m-0 min-w-0 border-0 p-0">
        <div key={step} ref={stepRef} className="animate-fade-in">
        {restoredNote?.kind === "profile" && (
          <div role="status" className="mb-6 flex items-start justify-between gap-3 rounded-lg bg-nice-gray p-3 text-sm text-neutral-700">
            <p className="min-w-0 break-words">
              {restoredNote.failed
                ? `You're signed in as ${restoredNote.email}, but we couldn't load your saved profile just now. Fill in the form as usual.`
                : restoredNote.found
                  ? `We've filled in your details from your profile${restoredNote.kept ? " and kept what you'd already typed" : ""}. Check they're still right.${
                      restoredNote.photos > 0
                        ? ` Your ${restoredNote.photos} saved digital${restoredNote.photos !== 1 ? "s are" : " is"} ready on the Digitals step.`
                        : ""
                    }`
                  : `You're signed in as ${restoredNote.email}. When you send this, we'll save your details for next time.`}
              {appliedOn &&
                ` You already applied for this casting on ${new Date(appliedOn).toLocaleDateString("en-AU", {
                  day: "numeric",
                  month: "long",
                })}.`}
            </p>
            <button
              type="button"
              onClick={notYou}
              className="-my-2 shrink-0 rounded-md px-1 py-2 text-sm font-medium text-nice-black underline underline-offset-2"
            >
              Not you?
            </button>
          </div>
        )}
        {restoredNote?.kind === "draft" && (
          <div role="status" className="mb-6 flex items-start justify-between gap-3 rounded-lg bg-nice-gray p-3 text-sm text-neutral-700">
            <p>
              Welcome back. We&apos;ve kept your answers{restoredNote.when ? ` from ${restoredNote.when}` : ""}.
              {restoredNote.photos > 0 && " Photos aren't saved on this device, so you'll need to add them again."}
              {restoredNote.bank && " We don't keep bank or tax details on this device, so please enter them again."}
            </p>
            <button
              type="button"
              onClick={startOver}
              className="-my-2 shrink-0 rounded-md px-1 py-2 text-sm font-medium text-nice-black underline underline-offset-2"
            >
              Start over
            </button>
          </div>
        )}
        {profileId && signedInEmail && restoredNote?.kind !== "profile" && (
          <p className="mb-3 flex flex-wrap items-center gap-x-1.5 text-xs text-neutral-500">
            <span className="min-w-0 break-all">
              Signed in as <span className="text-neutral-700">{signedInEmail}</span>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={notYou}
              className="-my-2 rounded-md py-2 underline underline-offset-2 hover:text-nice-black"
            >
              Not you?
            </button>
          </p>
        )}
        {step > 1 && (
          // A way back at the top too, so a long step (photos, the agreement) doesn't
          // need scrolling to the bottom first. py-3.5 gives a 44px tap area; the
          // negative margins keep the line where it was.
          <div className="mb-2 flex min-w-0 items-center gap-1.5 text-xs text-neutral-500">
            <button
              type="button"
              onClick={goBack}
              className="-my-3.5 -mx-2 inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-3.5 transition-colors hover:text-nice-black"
            >
              <span aria-hidden="true">←</span>
              {backIsToSigning ? "Back to signing" : "Back"}
            </button>
            <span aria-hidden="true">·</span>
            <p className="flex min-w-0 gap-1.5">
              <span className="truncate">{job.title}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">
                Step {step} of {TOTAL_STEPS}
              </span>
            </p>
          </div>
        )}
        {/* Welcome Screen */}
        {currentStepName === "welcome" && (
          <div className="space-y-6">
            {registerAgain ? (
              <button
                type="button"
                onClick={closeRegisterAgain}
                className="-mt-[22px] -mb-3.5 inline-flex items-center gap-1.5 py-3.5 text-xs text-neutral-500 hover:text-nice-black transition-colors"
              >
                <span aria-hidden="true">←</span>
                Back
              </button>
            ) : (backLink || !isRegistration) && (
              // py-3.5 gives a 44px tap area; the negative margins keep the spacing it had.
              <a
                href={backLink?.href ?? "/castings"}
                onClick={guardLeave}
                className="-mt-[22px] -mb-3.5 inline-flex items-center gap-1.5 py-3.5 text-xs text-neutral-500 hover:text-nice-black transition-colors"
              >
                <span aria-hidden="true">←</span>
                {backLink?.label ?? "All castings"}
              </a>
            )}
            {appliedOn && (
              <div role="status" className="rounded-lg bg-nice-gray p-3 text-sm text-neutral-700">
                You applied for this casting on{" "}
                {new Date(appliedOn).toLocaleDateString("en-AU", { day: "numeric", month: "long" })}. We&apos;ll be
                in touch if you&apos;re selected. If something&apos;s changed, you can apply again.
              </div>
            )}
            <div>
              <h1 className="text-2xl font-semibold break-words">{job.title}</h1>
              {job.description && (
                <p className="text-neutral-500 text-sm mt-3">{job.description}</p>
              )}
              {job.shoot_date && (
                <p className="text-neutral-500 text-sm mt-3">
                  Shoot date: {new Date(job.shoot_date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}
                </p>
              )}
            </div>

            {!isRegistration && whatYoullNeed(config).length > 0 && (
              <div className="rounded-lg bg-nice-gray p-4">
                <p className="text-xs font-medium text-neutral-600 mb-2">What you&apos;ll need</p>
                <ul className="space-y-1 text-sm text-neutral-600">
                  {whatYoullNeed(config).map((item) => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-neutral-500 mt-3">It takes about 5 minutes. We save your answers on this device as you go.</p>
              </div>
            )}

            {isRegistration && (
              <div className="rounded-lg bg-nice-gray p-4">
                <p className="text-sm text-neutral-700">
                  Welcome to Nice People. This takes about 10 minutes in {TOTAL_STEPS} short steps, and
                  we save your answers on this device as you go.
                </p>
                <p className="text-xs font-medium text-neutral-600 mt-4 mb-2">Have these handy</p>
                <ul className="space-y-1 text-sm text-neutral-600">
                  {[
                    "Your measurements",
                    "An emergency contact's name and phone number",
                    "Your bank details (BSB and account number)",
                    "Your ABN or TFN, if you have one",
                    "Portfolio photos, if you have them",
                  ].map((item) => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-neutral-500 mt-3">
                  At the end you&apos;ll read and sign our Talent Agreement. We email you a copy.
                </p>
              </div>
            )}

            {job.brief_url && (
              <div>
                <a href={job.brief_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                  <svg aria-hidden="true" className="w-4 h-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 13h6M9 17h4" />
                  </svg>
                  View shoot details (PDF)
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>
            )}
          </div>
        )}

        {/* About You */}
        {currentStepName === "about" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">About you</h2>
              <p className="text-neutral-500 text-sm">
                Let&apos;s start with the basics.
              </p>
              {!profileId && (
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  className="mt-2 -mb-2 inline-flex items-center gap-2 py-2 text-sm text-neutral-600 underline underline-offset-2 hover:text-nice-black"
                >
                  <GoogleIcon />
                  {googleLabel}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="First name"
                name="first_name"
                autoComplete="given-name"
                value={form.first_name}
                onChange={(v) => updateForm("first_name", v)}
                error={errFor("first_name")}
                required
              />
              <Input
                label="Last name"
                name="last_name"
                autoComplete="family-name"
                value={form.last_name}
                onChange={(v) => updateForm("last_name", v)}
                error={errFor("last_name")}
                required
              />
            </div>

            <Input
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={form.email}
              onChange={(v) => updateForm("email", v)}
              error={errFor("email")}
              onBlur={() => {
                const v = form.email.trim();
                if (v !== form.email) setForm((prev) => ({ ...prev, email: v }));
                if (v && !isEmail(v)) setFieldError("email", format("Check your email address. It should look like name@example.com."));
              }}
              required
            />

            {(isRegistration || config.about.fields.phone.enabled) && (
              <Input
                label="Phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                value={form.phone}
                onChange={(v) => updateForm("phone", v)}
                error={errFor("phone")}
                onBlur={() => {
                  if (form.phone.trim() && !isPhone(form.phone)) setFieldError("phone", format("Check your phone number, e.g. 0412 345 678."));
                }}
                required={isRegistration || config.about.fields.phone.required}
              />
            )}

            {isRegistration && (
              <Input
                label="Address"
                name="address"
                autoComplete="street-address"
                value={reg.address}
                onChange={(v) => updateReg("address", v)}
                error={errFor("address")}
                placeholder="Full address"
                required
              />
            )}

            {(isRegistration || config.about.fields.instagram.enabled) && (
              <Input
                label="Instagram handle"
                name="instagram"
                prefix="@"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.instagram}
                onChange={(v) => updateForm("instagram", v)}
                error={errFor("instagram")}
                required={isRegistration || config.about.fields.instagram.required}
              />
            )}

            {(isRegistration || config.about.fields.date_of_birth.enabled) && (
              <Input
                label="Date of birth"
                name="date_of_birth"
                type="date"
                autoComplete="bday"
                min="1920-01-01"
                max={todayIso()}
                value={form.date_of_birth}
                onChange={(v) => updateForm("date_of_birth", v)}
                error={errFor("date_of_birth")}
                required={isRegistration || config.about.fields.date_of_birth.required}
              />
            )}

            {(isRegistration || config.about.fields.gender.enabled) && (
              <ChoiceGroup
                label="Gender"
                options={["Male", "Female", "Non-binary", "Prefer not to say"].map((g) => ({ value: g, label: g }))}
                value={form.gender}
                onChange={(v) => updateForm("gender", v)}
                required={isRegistration || config.about.fields.gender.required}
                error={errFor("gender")}
              />
            )}
          </div>
        )}

        {/* Measurements */}
        {currentStepName === "measurements" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Measurements</h2>
              <p className="text-neutral-500 text-sm">
                Approximate is fine - no need to be exact.
              </p>
            </div>

            {config.measurements.fields.height_cm.enabled && (
              <Input
                label="Height (cm)"
                name="height_cm"
                inputMode="decimal"
                autoComplete="off"
                value={form.height_cm}
                onChange={(v) => updateForm("height_cm", v)}
                placeholder="e.g. 175"
                required={config.measurements.fields.height_cm.required}
                error={errFor("height_cm")}
                onBlur={() => measurementBlur("height_cm")}
              />
            )}

            {(config.measurements.fields.bust_cm.enabled || config.measurements.fields.waist_cm.enabled || config.measurements.fields.hips_cm.enabled) && (
              <div className="grid grid-cols-3 gap-3">
                {config.measurements.fields.bust_cm.enabled && (
                  <Input
                    label="Bust (cm)"
                    name="bust_cm"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.bust_cm}
                    onChange={(v) => updateForm("bust_cm", v)}
                    required={config.measurements.fields.bust_cm.required}
                    error={errFor("bust_cm")}
                    onBlur={() => measurementBlur("bust_cm")}
                  />
                )}
                {config.measurements.fields.waist_cm.enabled && (
                  <Input
                    label="Waist (cm)"
                    name="waist_cm"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.waist_cm}
                    onChange={(v) => updateForm("waist_cm", v)}
                    required={config.measurements.fields.waist_cm.required}
                    error={errFor("waist_cm")}
                    onBlur={() => measurementBlur("waist_cm")}
                  />
                )}
                {config.measurements.fields.hips_cm.enabled && (
                  <Input
                    label="Hips (cm)"
                    name="hips_cm"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.hips_cm}
                    onChange={(v) => updateForm("hips_cm", v)}
                    required={config.measurements.fields.hips_cm.required}
                    error={errFor("hips_cm")}
                    onBlur={() => measurementBlur("hips_cm")}
                  />
                )}
              </div>
            )}

            {config.measurements.fields.shoe_size.enabled && (
              <Input
                label="Shoe size (AU)"
                name="shoe_size"
                autoComplete="off"
                value={form.shoe_size}
                onChange={(v) => updateForm("shoe_size", v)}
                placeholder="e.g. 9"
                required={config.measurements.fields.shoe_size.required}
                error={errFor("shoe_size")}
              />
            )}

            {(config.measurements.fields.hair_color.enabled || config.measurements.fields.eye_color.enabled) && (
              <div className="grid grid-cols-2 gap-3">
                {config.measurements.fields.hair_color.enabled && (
                  <Input
                    label="Hair colour"
                    name="hair_color"
                    autoComplete="off"
                    value={form.hair_color}
                    onChange={(v) => updateForm("hair_color", v)}
                    placeholder="e.g. Brown"
                    required={config.measurements.fields.hair_color.required}
                    error={errFor("hair_color")}
                  />
                )}
                {config.measurements.fields.eye_color.enabled && (
                  <Input
                    label="Eye colour"
                    name="eye_color"
                    autoComplete="off"
                    value={form.eye_color}
                    onChange={(v) => updateForm("eye_color", v)}
                    placeholder="e.g. Blue"
                    required={config.measurements.fields.eye_color.required}
                    error={errFor("eye_color")}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Digitals */}
        {currentStepName === "digis" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Digitals</h2>
              <p className="text-neutral-500 text-sm">
                Digitals (or &quot;digis&quot;) are simple, unedited photos that show what you
                actually look like. Think of them as your raw reference photos: no
                filters, no heavy makeup, no fancy lighting.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-neutral-600 font-medium mb-1.5">What we need:</p>
                <ul className="text-xs text-neutral-600 space-y-1">
                  <li>• A clear headshot (face straight on)</li>
                  <li>• A full body shot (head to toe)</li>
                  <li>• A profile shot (side on)</li>
                  <li>• A smile shot</li>
                </ul>
                <p className="text-xs text-neutral-500 mt-2">
                  Natural light, plain background, minimal makeup. No editing or filters.
                  These help us see the real you.
                </p>
              </div>
            </div>

            <PhotoPicker
              id="digis"
              items={digiItems}
              max={config.digis?.max || 8}
              min={config.digis?.min || 1}
              required={!!config.digis?.required}
              error={errFor("digis")}
              onAdd={addDigiFiles}
              onRemove={removeDigis}
            />

            {(savedDigiUrls.length > 0 || spareSavedDigis.length > 0) && (
              <div>
                <p className="text-xs text-neutral-500">
                  Remove any saved photos that don&apos;t look like you now.
                </p>
                {spareSavedDigis.length > 0 && (
                  <div className="mt-4">
                    <p className="mb-2 text-xs font-medium text-neutral-600">
                      More saved digitals{digiItems.length >= (config.digis?.max || 8) ? ". Remove one above to use one of these." : ""}
                    </p>
                    <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
                      {spareSavedDigis.map((url, i) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => addSavedDigi(url)}
                          disabled={digiItems.length >= (config.digis?.max || 8)}
                          aria-label={`Add saved digital ${i + 1}`}
                          className="relative aspect-[3/4] overflow-hidden rounded-md bg-nice-gray transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- stored photos */}
                          <img src={url} alt="" className="h-full w-full object-cover" />
                          <span
                            aria-hidden="true"
                            className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-neutral-700"
                          >
                            <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                              <path d="M8 3v10M3 8h10" />
                            </svg>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Portfolio */}
        {currentStepName === "portfolio" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Portfolio</h2>
              <p className="text-neutral-500 text-sm">
                Portfolio photos are your best work from previous shoots, campaigns,
                or creative projects. These show us your range and how you look on
                camera in a professional setting.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-neutral-600 font-medium mb-1.5">Good examples:</p>
                <ul className="text-xs text-neutral-600 space-y-1">
                  <li>• Photos from professional or creative shoots</li>
                  <li>• Campaign or editorial work</li>
                  <li>• Behind-the-scenes or test shoots</li>
                  <li>• Strong self-tapes or content you&apos;re proud of</li>
                </ul>
                <p className="text-xs text-neutral-500 mt-2">
                  {config.portfolio?.required
                    ? "At least 1 photo required."
                    : "Don\u0027t have any yet? That\u0027s fine, skip this step. Your digitals are what matter most."}
                </p>
              </div>
            </div>

            <PhotoPicker
              id="portfolio"
              items={portfolioItems}
              max={config.portfolio?.max || 10}
              min={1}
              required={!!config.portfolio?.required}
              error={errFor("portfolio")}
              onAdd={addPortfolioFiles}
              onRemove={removePortfolio}
            />
          </div>
        )}

        {/* Portfolio (registration) */}
        {currentStepName === "portfolio_reg" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Portfolio photos</h2>
              <p className="text-neutral-500 text-sm">
                These help us build your profile on the Nice People site.
                It&apos;s the first thing clients see when they browse our
                talent, so strong images help you get booked.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-neutral-600 font-medium mb-1.5">What qualifies:</p>
                <ul className="text-xs text-neutral-600 space-y-1">
                  <li>&bull; Photos taken with a professional camera</li>
                  <li>&bull; Campaign, editorial or test shoot images</li>
                  <li>&bull; Anything shot by a photographer (not phone selfies)</li>
                </ul>
                <p className="text-xs text-neutral-600 mt-3">
                  We&apos;d recommend a minimum of 8 uploads.
                </p>
                <p className="text-xs text-neutral-500 mt-3">
                  <strong className="font-medium text-neutral-600">No portfolio yet?</strong>{" "}
                  That&apos;s totally OK, just skip this step. It lets us
                  know to organise some test shoots for you, and it
                  streamlines the process on our end.
                </p>
              </div>
            </div>

            <PhotoPicker
              id="portfolio"
              items={portfolioItems}
              max={REG_PORTFOLIO_MAX}
              onAdd={addPortfolioFiles}
              onRemove={removePortfolio}
            />
          </div>
        )}

        {/* Self Tape */}
        {currentStepName === "self_tape" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Self tape</h2>
              <p className="text-neutral-500 text-sm">
                Paste a link to your self tape video. YouTube, Vimeo, Google Drive,
                or any shareable link works.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-neutral-600 font-medium mb-1.5">What to include:</p>
                <ol className="text-xs text-neutral-600 space-y-1 list-decimal list-inside">
                  <li>Introduce yourself: your name, age, and where you&apos;re based.</li>
                  <li>Tell us about your experience: any shoots, ads, or brands you&apos;ve worked with.</li>
                  <li>If you&apos;re newer to it, just tell us a bit about yourself and why you&apos;re keen.</li>
                </ol>
                <p className="text-xs text-neutral-500 mt-2">
                  Make sure the link is set to public or &quot;anyone with the link&quot;.
                </p>
              </div>
            </div>

            <Input
              label="Video link"
              name="self_tape_url"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={form.self_tape_url}
              onChange={(v) => updateForm("self_tape_url", v)}
              error={errFor("self_tape_url")}
              onBlur={() => {
                const v = normaliseLink(form.self_tape_url);
                if (v !== form.self_tape_url) setForm((prev) => ({ ...prev, self_tape_url: v }));
                if (v && !isLink(v)) setFieldError("self_tape_url", format("That doesn't look like a link. Copy the full address from your browser or the app's Share button."));
              }}
              placeholder="https://..."
              required={config.self_tape?.required}
            />
          </div>
        )}

        {/* Previous Work */}
        {currentStepName === "previous_work" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Previous work</h2>
              <p className="text-neutral-500 text-sm">
                Share links to similar work you&apos;ve done, like UGC or brand
                work. Anything that shows your style.
              </p>
              <p className="text-xs text-neutral-500 mt-2">
                One link per line. YouTube, TikTok, Instagram, Drive, Vimeo or
                any link you can share.
              </p>
            </div>

            <TextArea
              label="Links"
              name="previous_work"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={form.previous_work}
              onChange={(v) => {
                updateForm("previous_work", v);
                setPreviousWorkHint("");
              }}
              error={errFor("previous_work")}
              hint={previousWorkHint || undefined}
              onBlur={() => {
                const v = normaliseLinkLines(form.previous_work);
                if (v !== form.previous_work) setForm((prev) => ({ ...prev, previous_work: v }));
                const bad = nonLinkLines(v);
                setPreviousWorkHint(
                  bad.length === 0
                    ? ""
                    : bad.length === 1
                      ? `Line ${bad[0]} doesn't look like a link. Check it before you send.`
                      : `Lines ${bad.join(", ")} don't look like links. Check them before you send.`
                );
              }}
              placeholder="https://..."
              rows={6}
              required={config.previous_work?.required}
            />
          </div>
        )}

        {/* Experience */}
        {currentStepName === "experience" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Experience</h2>
              <p className="text-neutral-500 text-sm">
                No experience needed. We just want to know where you&apos;re
                at.
              </p>
            </div>

            <ChoiceGroup
              label="Experience level"
              variant="card"
              options={[
                { value: "none", label: "No experience — this is new for me" },
                { value: "some", label: "A little — done a few shoots or projects" },
                { value: "experienced", label: "Experienced — regular work in modelling/acting" },
                { value: "professional", label: "Professional — this is my career" },
              ]}
              value={form.experience_level}
              onChange={(v) => updateForm("experience_level", v)}
            />

            <TextArea
              label="Anything else we should know?"
              name="experience_notes"
              value={form.experience_notes}
              onChange={(v) => updateForm("experience_notes", v)}
              placeholder="Previous work, special skills, availability..."
              rows={4}
            />
          </div>
        )}

        {/* Registration: Measurements */}
        {currentStepName === "measurements_reg" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Measurements</h2>
              <p className="text-neutral-500 text-sm">
                We need accurate measurements for client briefs and wardrobe fitting.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Height (cm)"
                name="height_cm"
                inputMode="decimal"
                autoComplete="off"
                value={form.height_cm}
                onChange={(v) => updateForm("height_cm", v)}
                onBlur={() => measurementBlur("height_cm")}
                error={errFor("height_cm")}
                placeholder="e.g. 175"
                required
              />
              <Input
                label="Weight (kg)"
                name="weight"
                inputMode="decimal"
                autoComplete="off"
                value={reg.weight}
                onChange={(v) => updateReg("weight", v)}
                onBlur={() => regMeasurementBlur("weight")}
                error={errFor("weight")}
                placeholder="e.g. 65"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Input
                label="Bust (cm)"
                name="bust_cm"
                inputMode="decimal"
                autoComplete="off"
                value={form.bust_cm}
                onChange={(v) => updateForm("bust_cm", v)}
                onBlur={() => measurementBlur("bust_cm")}
                error={errFor("bust_cm")}
                placeholder="e.g. 82"
              />
              <Input
                label="Waist (cm)"
                name="waist_cm"
                inputMode="decimal"
                autoComplete="off"
                value={form.waist_cm}
                onChange={(v) => updateForm("waist_cm", v)}
                onBlur={() => measurementBlur("waist_cm")}
                error={errFor("waist_cm")}
                placeholder="e.g. 62"
              />
              <Input
                label="Hips (cm)"
                name="hips_cm"
                inputMode="decimal"
                autoComplete="off"
                value={form.hips_cm}
                onChange={(v) => updateForm("hips_cm", v)}
                onBlur={() => measurementBlur("hips_cm")}
                error={errFor("hips_cm")}
                placeholder="e.g. 90"
              />
            </div>

            <Input
              label="Inseam (cm)"
              name="inseam"
              inputMode="decimal"
              autoComplete="off"
              value={reg.inseam}
              onChange={(v) => updateReg("inseam", v)}
              onBlur={() => regMeasurementBlur("inseam")}
              error={errFor("inseam")}
              placeholder="e.g. 80"
            />

            {/* Two across on phones so "Shoe size (AU)" fits on one line; three from 640px. */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-start">
              <Input
                label="Pants size"
                name="pants_size"
                autoComplete="off"
                value={reg.pants_size}
                onChange={(v) => updateReg("pants_size", v)}
                placeholder="e.g. 30"
              />
              <Input
                label="Top size"
                name="top_size"
                autoComplete="off"
                value={reg.top_size}
                onChange={(v) => updateReg("top_size", v)}
                placeholder="e.g. M"
              />
              <Input
                label="Shoe size (AU)"
                name="shoe_size"
                autoComplete="off"
                value={form.shoe_size}
                onChange={(v) => updateForm("shoe_size", v)}
                error={errFor("shoe_size")}
                placeholder="e.g. 9"
                required
              />
            </div>

            {/* Hair length gets its own row on phones so the three options stay on one line. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-3">
              <Input
                label="Hair colour"
                name="hair_color"
                autoComplete="off"
                value={form.hair_color}
                onChange={(v) => updateForm("hair_color", v)}
                error={errFor("hair_color")}
                placeholder="e.g. Brown"
                required
              />
              <ChoiceGroup
                label="Hair length"
                options={["Short", "Medium", "Long"].map((l) => ({ value: l, label: l }))}
                value={reg.hair_length}
                onChange={(v) => updateReg("hair_length", v)}
              />
            </div>

            <Input
              label="Eye colour"
              name="eye_color"
              autoComplete="off"
              value={form.eye_color}
              onChange={(v) => updateForm("eye_color", v)}
              error={errFor("eye_color")}
              placeholder="e.g. Blue"
              required
            />
          </div>
        )}

        {/* Registration: Experience */}
        {currentStepName === "experience_reg" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Experience & details</h2>
              <p className="text-neutral-500 text-sm">
                Tell us about your experience and how to find you online.
              </p>
            </div>

            <ChoiceGroup
              label="Experience level"
              variant="card"
              options={[
                { value: "none", label: "No experience - this is new for me" },
                { value: "some", label: "A little - done a few shoots or projects" },
                { value: "experienced", label: "Experienced - regular work in modelling/acting" },
                { value: "professional", label: "Professional - this is my career" },
              ]}
              value={form.experience_level}
              onChange={(v) => updateForm("experience_level", v)}
            />

            <Input
              label="Notable clients or brands"
              name="notable_clients"
              autoComplete="off"
              value={reg.notable_clients}
              onChange={(v) => updateReg("notable_clients", v)}
              placeholder="e.g. Nike, Bonds, Country Road"
            />

            <Input
              label="Languages spoken"
              name="languages"
              autoComplete="off"
              value={reg.languages}
              onChange={(v) => updateReg("languages", v)}
              placeholder="e.g. English, Italian"
            />

            <Input
              label="Special talents"
              name="special_talents"
              autoComplete="off"
              value={reg.special_talents}
              onChange={(v) => updateReg("special_talents", v)}
              placeholder="e.g. Dancing, surfing, skateboarding"
            />

            <Input
              label="TikTok handle"
              name="social_tiktok"
              prefix="@"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={reg.social_tiktok}
              onChange={(v) => updateReg("social_tiktok", v)}
            />

            <TextArea
              label="Availability"
              name="availability"
              value={reg.availability}
              onChange={(v) => updateReg("availability", v)}
              placeholder="Any dates you're unavailable, or restrictions on your schedule..."
              rows={3}
            />

            <Input
              label="How did you hear about Nice People?"
              name="how_heard"
              autoComplete="off"
              value={reg.how_heard}
              onChange={(v) => updateReg("how_heard", v)}
              placeholder="e.g. Instagram, referral, Google"
            />
          </div>
        )}

        {/* Registration: Emergency Contact */}
        {currentStepName === "emergency" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Emergency contact</h2>
              <p className="text-neutral-500 text-sm">
                Someone we can contact in case of an emergency on set.
              </p>
            </div>

            <Input
              label="Contact name"
              name="emergency_contact_name"
              autoComplete="off"
              autoCapitalize="words"
              value={reg.emergency_contact_name}
              onChange={(v) => updateReg("emergency_contact_name", v)}
              error={errFor("emergency_contact_name")}
              required
            />

            <Input
              label="Relationship"
              name="emergency_contact_relationship"
              autoComplete="off"
              value={reg.emergency_contact_relationship}
              onChange={(v) => updateReg("emergency_contact_relationship", v)}
              error={errFor("emergency_contact_relationship")}
              placeholder="e.g. Partner, parent, friend"
              required
            />

            <Input
              label="Phone number"
              name="emergency_contact_phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={reg.emergency_contact_phone}
              onChange={(v) => updateReg("emergency_contact_phone", v)}
              onBlur={() => {
                const v = reg.emergency_contact_phone.trim();
                if (v && !isPhone(v)) setFieldError("emergency_contact_phone", format("Check the phone number, e.g. 0412 345 678."));
              }}
              error={errFor("emergency_contact_phone")}
              required
            />
          </div>
        )}

        {/* Registration: Payment Details */}
        {currentStepName === "payment" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Payment details</h2>
              <p className="text-neutral-500 text-sm">
                So we can pay you. These details are kept confidential and only used for payment processing.
              </p>
            </div>

            <Input
              label="ABN"
              name="abn"
              inputMode="numeric"
              autoComplete="off"
              value={reg.abn}
              onChange={(v) => updateReg("abn", v)}
              onBlur={() => {
                if (reg.abn.trim() && !isAbn(reg.abn)) setFieldError("abn", format("An ABN has 11 digits. Leave it blank if you don't have one."));
              }}
              error={errFor("abn")}
              hint="Australian Business Number. Only if you have one."
              placeholder="11 digit ABN"
            />

            <Input
              label="TFN"
              mask
              name="tfn"
              inputMode="numeric"
              autoComplete="off"
              value={reg.tfn}
              onChange={(v) => updateReg("tfn", v)}
              onBlur={() => {
                if (reg.tfn.trim() && !isTfn(reg.tfn)) setFieldError("tfn", format("A TFN has 8 or 9 digits. Leave it blank if you'd rather not give it now."));
              }}
              error={errFor("tfn")}
              hint="Tax file number. Optional."
              placeholder="Tax file number"
            />

            <div className="pt-2">
              <p className="text-xs text-neutral-500 uppercase tracking-wider font-medium mb-3">Bank details</p>
              <div className="space-y-3">
                <Input
                  label="Bank name"
                  name="bank_name"
                  autoComplete="off"
                  value={reg.bank_name}
                  onChange={(v) => updateReg("bank_name", v)}
                  error={errFor("bank_name")}
                  placeholder="e.g. Commonwealth Bank"
                  required
                />
                <div className="grid grid-cols-2 gap-3 items-start">
                  <Input
                    label="BSB"
                    mask
                    name="bank_bsb"
                    inputMode="numeric"
                    autoComplete="off"
                    value={reg.bank_bsb}
                    onChange={(v) => updateReg("bank_bsb", v)}
                    onBlur={() => {
                      if (reg.bank_bsb.trim() && !isBsb(reg.bank_bsb)) setFieldError("bank_bsb", format("A BSB is 6 digits, e.g. 063-000."));
                    }}
                    error={errFor("bank_bsb")}
                    placeholder="e.g. 063-000"
                    required
                  />
                  <Input
                    label="Account number"
                    mask
                    name="bank_account"
                    inputMode="numeric"
                    autoComplete="off"
                    value={reg.bank_account}
                    onChange={(v) => updateReg("bank_account", v)}
                    onBlur={() => {
                      if (reg.bank_account.trim() && !isAccountNumber(reg.bank_account)) setFieldError("bank_account", format("Use digits only for the account number."));
                    }}
                    error={errFor("bank_account")}
                    required
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Registration: Code of Conduct */}
        {currentStepName === "code_of_conduct" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Code of Conduct</h2>
              <p className="text-neutral-500 text-sm">
                Please read our code of conduct carefully. By proceeding you agree to uphold these standards.
              </p>
            </div>

            <ReadingBox label="Code of Conduct" maxHeightClass="sm:max-h-[50vh]" className="space-y-5 text-sm text-neutral-600 leading-relaxed sm:pr-2 pb-2">
              <div>
                <h3 className="font-semibold text-nice-black mb-1">1. Punctuality & Reliability</h3>
                <p>Arrive on time to all bookings, call times, castings, and meetings. If unforeseen circumstances arise, communicate with Nice People Management as soon as possible. Repeated tardiness or no-shows may affect future booking opportunities and could result in termination of representation.</p>
              </div>
              <div>
                <h3 className="font-semibold text-nice-black mb-1">2. Professional Presence</h3>
                <p>You are representing yourself and Nice People Management at every job. Please present yourself in a professional and respectful manner at all times. This includes appropriate grooming and clean digitals.</p>
              </div>
              <div>
                <h3 className="font-semibold text-nice-black mb-1">3. Clear Communication</h3>
                <p>Respond to calls, texts, and emails from your booker promptly. If you are unavailable for a period, let your booker know in advance. Communication is key to a successful working relationship.</p>
              </div>
              <div>
                <h3 className="font-semibold text-nice-black mb-1">4. Preparation and Awareness</h3>
                <p>Read and understand your call sheet before arriving on set. Know the location, wardrobe brief, call time, and any special requirements. Being informed shows professionalism and respect for everyone on set.</p>
              </div>
              <div>
                <h3 className="font-semibold text-nice-black mb-1">5. A Culture of Respect</h3>
                <p>Treat all crew, clients, and fellow talent with kindness and professionalism. Nice People has zero tolerance for discrimination, harassment, or bullying. If you experience or witness inappropriate behaviour on set, please report it to your booker immediately.</p>
              </div>
              <div>
                <h3 className="font-semibold text-nice-black mb-1">6. Your Wellbeing is the Priority</h3>
                <p>You should never feel pressured into anything that makes you uncomfortable. If at any point during a job you feel unsafe or unsure, contact your booker immediately. Your safety comes first, always.</p>
              </div>
            </ReadingBox>

            <div className="pt-2">
              <Checkbox
                name="code_of_conduct_agreed"
                label="I have read and agree to the Nice People Code of Conduct"
                checked={reg.code_of_conduct_agreed}
                onChange={(v) => updateReg("code_of_conduct_agreed", v)}
                error={errFor("code_of_conduct_agreed")}
              />
            </div>
          </div>
        )}

        {/* Registration: Talent Agreement */}
        {currentStepName === "agreement" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Talent Agreement</h2>
              <p className="text-neutral-500 text-sm">
                Please review the agreement below and sign to complete your registration.
              </p>
            </div>

            <RegistrationReview
              form={form}
              reg={reg}
              portfolioCount={portfolioFiles.length}
              open={reviewOpen}
              onOpenChange={setReviewOpen}
              onEdit={editFromReview}
            />

            <div className="border border-nice-border rounded-xl overflow-hidden">
              {/* Document header */}
              <div className="bg-nice-gray px-5 py-4 border-b border-nice-border">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-neutral-500 uppercase tracking-wider font-medium">Talent Contract</p>
                    <p className="text-sm font-semibold text-nice-black mt-0.5">Nice People Talent Agency</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    {AGREEMENT_CLAUSE_COUNT} clauses
                  </div>
                </div>
              </div>

              {/* Document body */}
              <ReadingBox label="Talent Agreement" maxHeightClass="sm:max-h-[45vh]" className="px-5 py-5 space-y-5 text-sm text-neutral-600 leading-relaxed">
                <div className="text-sm text-neutral-700">
                  <p>This agreement is made between:</p>
                  <div className="mt-2 grid grid-cols-2 gap-4">
                    <div className="p-3 bg-nice-gray rounded-lg">
                      <p className="text-xs text-neutral-500 mb-1">Performer</p>
                      <p className="font-medium text-nice-black">{form.first_name} {form.last_name}</p>
                    </div>
                    <div className="p-3 bg-nice-gray rounded-lg">
                      <p className="text-xs text-neutral-500 mb-1">Representative</p>
                      <p className="font-medium text-nice-black">Nice People Talent Agency</p>
                      <p className="text-xs text-neutral-500">{AGENCY_ADDRESS}</p>
                    </div>
                  </div>
                </div>

                {AGREEMENT_CLAUSES.map((clause) => (
                  <div key={clause.number}>
                    <h3 className="font-semibold text-nice-black mb-1">
                      [{clause.number}] {clause.title}
                    </h3>
                    {clause.blocks.map((block, bi) =>
                      block.kind === "p" ? (
                        <p key={bi} className="mb-1 last:mb-0">
                          {block.text}
                        </p>
                      ) : (
                        <ul key={bi} className="space-y-1 text-neutral-500 my-1.5 pl-1">
                          {block.items.map((item, ii) => (
                            <li key={ii}>&bull;&nbsp; {item}</li>
                          ))}
                        </ul>
                      )
                    )}
                  </div>
                ))}
              </ReadingBox>
            </div>

            {/* Signing area - DocuSign style */}
            <div className="border-2 border-dashed border-nice-border rounded-xl p-5 space-y-5 bg-nice-gray/30">
              <div className="flex items-center gap-2 text-xs text-neutral-500 uppercase tracking-wider font-medium">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
                Sign here
              </div>

              <Checkbox
                name="agreement_signed"
                label="I have read and agree to the Nice People Talent Agreement"
                checked={reg.agreement_signed}
                onChange={(v) => updateReg("agreement_signed", v)}
                error={errFor("agreement_signed")}
              />

              <div>
                <label
                  htmlFor="agreement-signature"
                  className="block text-xs text-neutral-500 uppercase tracking-wider font-medium mb-2"
                >
                  Full legal name
                </label>
                <input
                  id="agreement-signature"
                  name="agreement_signature"
                  type="text"
                  autoComplete="name"
                  autoCapitalize="words"
                  value={reg.agreement_signature}
                  onChange={(e) => updateReg("agreement_signature", e.target.value)}
                  placeholder="Type your full name to sign"
                  aria-invalid={errFor("agreement_signature") ? true : undefined}
                  aria-describedby={errFor("agreement_signature") ? "agreement-signature-msg" : undefined}
                  className={`w-full px-4 py-4 rounded-lg border-2 bg-white text-lg focus:outline-none focus:border-nice-black transition-colors ${
                    errFor("agreement_signature") ? "border-red-300" : "border-nice-border"
                  }`}
                  style={{ fontFamily: "'Georgia', 'Times New Roman', serif" }}
                />
                {errFor("agreement_signature") && (
                  <p id="agreement-signature-msg" className="error-text mt-1.5">
                    {errFor("agreement_signature")}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-neutral-500 pt-1">
                <span>Date: {new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}</span>
                <span>Electronic signature</span>
              </div>

              {reg.agreement_signed && reg.agreement_signature.trim() && (
                <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 px-3 py-2 rounded-lg">
                  <svg aria-hidden="true" className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Ready to sign as {reg.agreement_signature.trim()}.
                </div>
              )}
            </div>
          </div>
        )}

        </div>{/* end animate-fade-in */}

        {/* Error */}
        {error && (
          <div id="form-error" role="alert" tabIndex={-1} className="mt-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg">
            {error}
          </div>
        )}

        {/* Navigation. While these buttons are near the bottom of the screen,
            toasts (Photo removed · Undo) sit above them rather than over them. */}
        <div ref={setNavButtons}>
        <ToastClearance target={navButtons} />
        <div className="flex gap-3 mt-8">
          {step > 1 && (
            <button type="button" onClick={goBack} className="btn btn-secondary btn-lg px-6">
              {backIsToSigning ? "Back to signing" : "Back"}
            </button>
          )}

          {step < TOTAL_STEPS ? (
            <button type="submit" className="btn btn-primary btn-lg flex-1">
              {getButtonLabel()}
            </button>
          ) : (
            <button type="submit" aria-busy={submitting || undefined} className="btn btn-primary btn-lg flex-1 disabled:opacity-100">
              {submitting && <Spinner />}
              {!submitting
                ? getButtonLabel()
                : submitPhase === "uploading"
                  ? `Uploading photos (${uploadCount.done} of ${uploadCount.total})`
                  : submitPhase === "saving"
                    ? `Saving your ${isRegistration ? "registration" : "application"}`
                    : "Sending"}
            </button>
          )}
        </div>
        {step === TOTAL_STEPS && (
          <p className="hint mt-3">
            {"You'll also get our newsletter: castings, events and workshops. Unsubscribe any time."}
          </p>
        )}
        {returnToSigning && !backIsToSigning && isRegistration && currentStepName !== "agreement" && (
          <button type="button" onClick={() => backToSigning()} className="btn btn-ghost btn-lg mt-3 w-full">
            Back to signing
          </button>
        )}
        {currentStepName === "welcome" && !profileId && (
          // A registration is usually someone's first time, so the Google option
          // is a quieter link there; on castings it's a full button.
          <button
            type="button"
            onClick={signInWithGoogle}
            className={
              isRegistration
                ? "mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-center text-sm text-neutral-600 underline underline-offset-2 hover:text-nice-black"
                : "btn btn-secondary btn-lg mt-3 h-auto min-h-11 w-full whitespace-normal py-2.5 text-center text-neutral-700"
            }
          >
            <GoogleIcon />
            {googleLabel}
          </button>
        )}
        </div>
        </fieldset>
        {submitting && (
          <div className="mt-4" aria-hidden="true">
            <div className="h-1 rounded-full bg-nice-border overflow-hidden">
              <div
                className="h-full bg-nice-black transition-[width] duration-300"
                style={{
                  width:
                    submitPhase === "uploading" && uploadCount.total > 0
                      ? `${10 + (uploadCount.done / uploadCount.total) * 75}%`
                      : submitPhase === "saving"
                        ? "92%"
                        : "6%",
                }}
              />
            </div>
            <p className="mt-3 text-center text-xs text-neutral-500">Please keep this page open until it&apos;s sent.</p>
          </div>
        )}
        </form>
      </main>
    </div>
  );
}
