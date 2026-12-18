"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AGREEMENT_CLAUSES,
  AGREEMENT_CLAUSE_COUNT,
  AGENCY_ADDRESS,
} from "@/lib/talent-agreement";
import Image from "next/image";
import { createClient } from "@supabase/supabase-js";
import { StatePage } from "@/components/ui/StatePage";
import { NotFoundState } from "@/components/ui/NotFoundState";
import { Skeleton } from "@/components/ui/Skeleton";
import { usePageTitle } from "@/components/ui/usePageTitle";
import { Spinner } from "@/components/ui/Spinner";
import { useConfirm } from "@/components/ui/UIProvider";
import { FormHeader } from "@/components/form/FormHeader";
import { resolveBackLink, type BackLink } from "@/components/form/backLink";
import { Input, TextArea, ChoiceGroup } from "@/components/form/Field";
import { PhotoPicker, previewFor } from "@/components/form/PhotoPicker";
import {
  type Issues,
  required,
  format,
  isEmail,
  isPhone,
  isBirthDate,
  measurementProblem,
  isShoeSize,
  normaliseInstagram,
  normaliseLink,
  normaliseLinkLines,
  isLink,
  countLinkLines,
  nonLinkLines,
} from "@/components/form/validation";

const INSTAGRAM_URL = "https://www.instagram.com/nicepeopleau/";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

interface FieldConfig {
  enabled: boolean;
  required: boolean;
}

interface MeasurementFields {
  height_cm: FieldConfig;
  bust_cm: FieldConfig;
  waist_cm: FieldConfig;
  hips_cm: FieldConfig;
  shoe_size: FieldConfig;
  hair_color: FieldConfig;
  eye_color: FieldConfig;
}

interface AboutFields {
  phone: FieldConfig;
  instagram: FieldConfig;
  date_of_birth: FieldConfig;
  gender: FieldConfig;
}

interface AssetConfig {
  digis: { enabled: boolean; required: boolean; min: number; max: number };
  portfolio: { enabled: boolean; required: boolean; max: number };
  self_tape: { enabled: boolean; required: boolean };
  previous_work: { enabled: boolean; required: boolean };
  measurements: { enabled: boolean; fields: MeasurementFields };
  about: { fields: AboutFields };
  experience: { enabled: boolean };
}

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
}

const fc = (enabled = true, required = false): FieldConfig => ({ enabled, required });

const DEFAULT_ASSET_CONFIG: AssetConfig = {
  digis: { enabled: true, required: true, min: 4, max: 8 },
  portfolio: { enabled: true, required: false, max: 10 },
  self_tape: { enabled: false, required: false },
  previous_work: { enabled: false, required: false },
  measurements: {
    enabled: true,
    fields: { height_cm: fc(), bust_cm: fc(), waist_cm: fc(), hips_cm: fc(), shoe_size: fc(), hair_color: fc(), eye_color: fc() },
  },
  about: {
    fields: { phone: fc(), instagram: fc(), date_of_birth: fc(), gender: fc() },
  },
  experience: { enabled: true },
};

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

// Talent registration collects a fuller portfolio than a one-off casting
// callout, so it has its own upload cap independent of a job's asset_config.
const REG_PORTFOLIO_MAX = 15;

/** Today as YYYY-MM-DD in local time, for date fields' max. */
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function normalizeField(val: unknown, def: FieldConfig): FieldConfig {
  if (typeof val === "boolean") return { enabled: val, required: false };
  if (val && typeof val === "object") return { enabled: (val as FieldConfig).enabled ?? def.enabled, required: (val as FieldConfig).required ?? def.required };
  return def;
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
  const [job, setJob] = useState<JobInfo | null>(null);
  const [jobLoading, setJobLoading] = useState(true);
  const [jobError, setJobError] = useState<JobError>("");
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  // What the Submit button says while sending: uploading (with a count), then saving.
  const [submitPhase, setSubmitPhase] = useState<"" | "starting" | "uploading" | "saving">("");
  const [uploadCount, setUploadCount] = useState({ done: 0, total: 0 });
  const router = useRouter();
  const confirm = useConfirm();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  // "Back to castings" or "Back to nicepeople.au", only when we know where the
  // visitor came from. Worked out once the casting is loaded (see backLink.ts).
  const [backLink, setBackLink] = useState<BackLink | null>(null);

  usePageTitle(job?.title);

  const applyJobResult = useCallback((result: JobFetchResult) => {
    setJobError(result.error);
    if (result.job) {
      setJob(result.job);
      setBackLink(resolveBackLink(String(slug), result.job.visibility));
    }
    setJobLoading(false);
  }, [slug]);

  useEffect(() => {
    fetchJob(String(slug)).then(applyJobResult);
  }, [slug, applyJobResult]);

  const retryJob = () => {
    setJobError("");
    setJobLoading(true);
    fetchJob(String(slug)).then(applyJobResult);
  };


  const [digiFiles, setDigiFiles] = useState<File[]>([]);
  const [savedDigiUrls, setSavedDigiUrls] = useState<string[]>([]);
  const [portfolioFiles, setPortfolioFiles] = useState<File[]>([]);
  // Previews come straight from the photos, so they can't drift out of step.
  const digiItems = useMemo(
    () => [
      ...savedDigiUrls.map((url) => ({ key: url, src: url })),
      ...digiFiles.map((f) => ({ key: previewFor(f), src: previewFor(f) })),
    ],
    [savedDigiUrls, digiFiles]
  );
  const portfolioItems = useMemo(
    () => portfolioFiles.map((f) => ({ key: previewFor(f), src: previewFor(f) })),
    [portfolioFiles]
  );
  const portfolioPreviews = portfolioItems.map((item) => item.src);
  const portfolioInputRef = useRef<HTMLInputElement>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [uploadedDigiUrls, setUploadedDigiUrls] = useState<string[]>([]);

  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    instagram: "",
    date_of_birth: "",
    gender: "",
    height_cm: "",
    bust_cm: "",
    waist_cm: "",
    hips_cm: "",
    shoe_size: "",
    hair_color: "",
    eye_color: "",
    experience_level: "none",
    experience_notes: "",
    self_tape_url: "",
    previous_work: "",
  });

  const [reg, setReg] = useState({
    address: "",
    weight: "",
    pants_size: "",
    top_size: "",
    hair_length: "",
    inseam: "",
    languages: "",
    special_talents: "",
    notable_clients: "",
    availability: "",
    social_tiktok: "",
    emergency_contact_name: "",
    emergency_contact_relationship: "",
    emergency_contact_phone: "",
    abn: "",
    tfn: "",
    bank_name: "",
    bank_bsb: "",
    bank_account: "",
    how_heard: "",
    code_of_conduct_agreed: false,
    agreement_signed: false,
    agreement_signature: "",
  });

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
  const hasDraftRef = useRef(false);

  // Restore saved draft on mount
  useEffect(() => {
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      try {
        const draft = JSON.parse(saved);
        if (draft.form) setForm((prev) => ({ ...prev, ...draft.form }));
        if (draft.reg) setReg((prev) => ({ ...prev, ...draft.reg }));
        if (draft.step && draft.step > 1) setStep(draft.step);
        hasDraftRef.current = true;
      } catch {
        localStorage.removeItem(draftKey);
      }
    }
  }, [draftKey]);

  // Save draft whenever form/reg/step changes (after initial load)
  useEffect(() => {
    if (submitted) {
      localStorage.removeItem(draftKey);
      return;
    }
    // Don't save on the welcome step with empty form
    if (step <= 1 && !form.first_name && !hasDraftRef.current) return;
    const draft = { form, reg, step, savedAt: new Date().toISOString() };
    localStorage.setItem(draftKey, JSON.stringify(draft));
  }, [form, reg, step, submitted, draftKey]);

  // Check for autofill data from Google sign-in
  useEffect(() => {
    const autofill = sessionStorage.getItem("np_autofill");
    if (autofill) {
      sessionStorage.removeItem("np_autofill");
      const p = JSON.parse(autofill);
      setProfileId(p.id);
      setForm((prev) => ({
        ...prev,
        first_name: p.first_name || prev.first_name,
        last_name: p.last_name || prev.last_name,
        email: p.email || prev.email,
        phone: p.phone || prev.phone,
        instagram: p.instagram || prev.instagram,
        date_of_birth: p.date_of_birth || prev.date_of_birth,
        gender: p.gender || prev.gender,
        height_cm: p.height_cm ? String(p.height_cm) : prev.height_cm,
        bust_cm: p.bust_cm ? String(p.bust_cm) : prev.bust_cm,
        waist_cm: p.waist_cm ? String(p.waist_cm) : prev.waist_cm,
        hips_cm: p.hips_cm ? String(p.hips_cm) : prev.hips_cm,
        shoe_size: p.shoe_size || prev.shoe_size,
        hair_color: p.hair_color || prev.hair_color,
        eye_color: p.eye_color || prev.eye_color,
        experience_level: p.experience_level || prev.experience_level,
        experience_notes: p.experience_notes || prev.experience_notes,
      }));
      // Pre-load saved digis
      if (p.saved_digis && p.saved_digis.length > 0) {
        setSavedDigiUrls(p.saved_digis);
      }
      // Skip to About You step (step 2)
      setStep(2);
    }
  }, []);

  // Merge job config with defaults for backward compatibility with old jobs
  const config = useMemo((): AssetConfig => {
    const raw = job?.asset_config as Record<string, unknown> | undefined;
    if (!raw) return DEFAULT_ASSET_CONFIG;
    const r = raw as Partial<AssetConfig>;
    const rawMF = (r.measurements as Record<string, unknown>)?.fields as Record<string, unknown> | undefined;
    const rawAF = (r.about as Record<string, unknown>)?.fields as Record<string, unknown> | undefined;
    return {
      digis: { ...DEFAULT_ASSET_CONFIG.digis, ...r.digis },
      portfolio: { ...DEFAULT_ASSET_CONFIG.portfolio, ...r.portfolio },
      self_tape: { ...DEFAULT_ASSET_CONFIG.self_tape, ...r.self_tape },
      previous_work: { ...DEFAULT_ASSET_CONFIG.previous_work, ...r.previous_work },
      measurements: {
        enabled: (r.measurements as { enabled?: boolean })?.enabled ?? true,
        fields: {
          height_cm: normalizeField(rawMF?.height_cm, DEFAULT_ASSET_CONFIG.measurements.fields.height_cm),
          bust_cm: normalizeField(rawMF?.bust_cm, DEFAULT_ASSET_CONFIG.measurements.fields.bust_cm),
          waist_cm: normalizeField(rawMF?.waist_cm, DEFAULT_ASSET_CONFIG.measurements.fields.waist_cm),
          hips_cm: normalizeField(rawMF?.hips_cm, DEFAULT_ASSET_CONFIG.measurements.fields.hips_cm),
          shoe_size: normalizeField(rawMF?.shoe_size, DEFAULT_ASSET_CONFIG.measurements.fields.shoe_size),
          hair_color: normalizeField(rawMF?.hair_color, DEFAULT_ASSET_CONFIG.measurements.fields.hair_color),
          eye_color: normalizeField(rawMF?.eye_color, DEFAULT_ASSET_CONFIG.measurements.fields.eye_color),
        },
      },
      about: {
        fields: {
          phone: normalizeField(rawAF?.phone, DEFAULT_ASSET_CONFIG.about.fields.phone),
          instagram: normalizeField(rawAF?.instagram, DEFAULT_ASSET_CONFIG.about.fields.instagram),
          date_of_birth: normalizeField(rawAF?.date_of_birth, DEFAULT_ASSET_CONFIG.about.fields.date_of_birth),
          gender: normalizeField(rawAF?.gender, DEFAULT_ASSET_CONFIG.about.fields.gender),
        },
      },
      experience: { enabled: (r.experience as { enabled?: boolean })?.enabled ?? true },
    };
  }, [job?.asset_config]);

  // Build dynamic steps
  const steps = useMemo(() => {
    if (isRegistration) {
      return ["welcome", "about", "measurements_reg", "experience_reg", "portfolio_reg", "emergency", "payment", "code_of_conduct", "agreement"];
    }
    const s: string[] = ["welcome", "about"];
    if (config.measurements.enabled) s.push("measurements");
    if (config.digis.enabled) s.push("digis");
    if (config.portfolio.enabled) s.push("portfolio");
    if (config.self_tape.enabled) s.push("self_tape");
    if (config.previous_work.enabled) s.push("previous_work");
    if (config.experience.enabled) s.push("experience");
    return s;
  }, [config, isRegistration]);

  const TOTAL_STEPS = steps.length;
  const currentStepName = steps[step - 1];

  const updateForm = (field: string, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    clearFieldError(field);
  };

  const addDigiFiles = (files: File[]) => {
    clearFieldError("digis");
    setDigiFiles((prev) => [...prev, ...files]);
  };

  /** Removes a digital and returns a function that puts it back (for Undo). */
  const removeDigis = (index: number) => {
    const max = config.digis?.max || 8;
    if (index < savedDigiUrls.length) {
      const url = savedDigiUrls[index];
      setSavedDigiUrls((prev) => prev.filter((_, i) => i !== index));
      return () =>
        setSavedDigiUrls((prev) => {
          if (prev.includes(url) || prev.length + digiFiles.length >= max) return prev;
          const next = [...prev];
          next.splice(index, 0, url);
          return next;
        });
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
    setPortfolioFiles((prev) => [...prev, ...files].slice(0, max));
  };

  const handlePortfolio = (e: React.ChangeEvent<HTMLInputElement>) => {
    addPortfolioFiles(Array.from(e.target.files || []));
    e.target.value = "";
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

  const canProceed = (name: string) => {
    if (name === "welcome") return true;
    if (name === "about") {
      if (!form.first_name || !form.last_name || !form.email) return false;
      if (isRegistration) {
        if (!form.phone.trim() || !reg.address.trim() || !form.date_of_birth || !form.gender) return false;
        return true;
      }
      const af = config.about.fields;
      if (af.phone.enabled && af.phone.required && !form.phone.trim()) return false;
      if (af.instagram.enabled && af.instagram.required && !form.instagram.trim()) return false;
      if (af.date_of_birth.enabled && af.date_of_birth.required && !form.date_of_birth) return false;
      if (af.gender.enabled && af.gender.required && !form.gender) return false;
      return true;
    }
    if (name === "measurements") {
      const mf = config.measurements.fields;
      if (mf.height_cm.enabled && mf.height_cm.required && !form.height_cm) return false;
      if (mf.bust_cm.enabled && mf.bust_cm.required && !form.bust_cm) return false;
      if (mf.waist_cm.enabled && mf.waist_cm.required && !form.waist_cm) return false;
      if (mf.hips_cm.enabled && mf.hips_cm.required && !form.hips_cm) return false;
      if (mf.shoe_size.enabled && mf.shoe_size.required && !form.shoe_size.trim()) return false;
      if (mf.hair_color.enabled && mf.hair_color.required && !form.hair_color.trim()) return false;
      if (mf.eye_color.enabled && mf.eye_color.required && !form.eye_color.trim()) return false;
      return true;
    }
    if (name === "digis") {
      if (config.digis?.required) {
        return (digiFiles.length + savedDigiUrls.length) >= (config.digis?.min || 1);
      }
      return true;
    }
    if (name === "portfolio") {
      if (config.portfolio?.required) return portfolioFiles.length > 0;
      return true;
    }
    if (name === "self_tape") {
      if (config.self_tape?.required) return form.self_tape_url.trim().length > 0;
      return true;
    }
    if (name === "previous_work") {
      if (config.previous_work?.required) return form.previous_work.trim().length > 0;
      return true;
    }
    if (name === "measurements_reg") {
      return !!form.height_cm && !!form.hair_color.trim() && !!form.eye_color.trim() && !!form.shoe_size.trim();
    }
    if (name === "experience_reg") {
      return true; // all optional
    }
    if (name === "emergency") {
      return !!reg.emergency_contact_name.trim() && !!reg.emergency_contact_phone.trim() && !!reg.emergency_contact_relationship.trim();
    }
    if (name === "payment") {
      return !!reg.bank_name.trim() && !!reg.bank_bsb.trim() && !!reg.bank_account.trim();
    }
    if (name === "code_of_conduct") {
      return reg.code_of_conduct_agreed;
    }
    if (name === "agreement") {
      return reg.agreement_signed && reg.agreement_signature.trim().length > 0;
    }
    return true;
  };


  /** Leaving a size field: drop a typed "cm" and say if the number can't be right. */
  const measurementBlur = (key: string) => {
    const raw = (form as Record<string, string>)[key] ?? "";
    const v = raw.trim().replace(/\s*cm$/i, "");
    if (v !== raw) setForm((prev) => ({ ...prev, [key]: v }));
    const problem = measurementProblem(key, v);
    if (problem) setFieldError(key, format(problem));
  };

  // What's wrong with a step, field by field. Only things that can't be right:
  // empty required fields and values that aren't an email, phone, date, size or link.
  const validateStep = (name: string): Issues => {
    const out: Issues = {};
    const f = form as Record<string, string>;
    if (name === "about") {
      const af = config.about.fields;
      if (!form.first_name.trim()) out.first_name = required("Enter your first name.");
      if (!form.last_name.trim()) out.last_name = required("Enter your last name.");
      if (!form.email.trim()) out.email = required("Enter your email address.");
      else if (!isEmail(form.email)) out.email = format("Check your email address. It should look like name@example.com.");
      if (isRegistration || af.phone.enabled) {
        if (!form.phone.trim()) {
          if (isRegistration || af.phone.required) out.phone = required("Enter your phone number.");
        } else if (!isPhone(form.phone)) {
          out.phone = format("Check your phone number, e.g. 0412 345 678.");
        }
      }
      if (isRegistration && !reg.address.trim()) out.address = required("Enter your address.");
      // Registration shows Instagram with a * but has never required it; that's left as it was.
      if (!isRegistration && af.instagram.enabled && af.instagram.required && !normaliseInstagram(form.instagram)) {
        out.instagram = required("Enter your Instagram handle.");
      }
      if (isRegistration || af.date_of_birth.enabled) {
        if (!form.date_of_birth) {
          if (isRegistration || af.date_of_birth.required) out.date_of_birth = required("Enter your date of birth.");
        } else if (!isBirthDate(form.date_of_birth, todayIso())) {
          out.date_of_birth = format("Check your date of birth.");
        }
      }
      if ((isRegistration || (af.gender.enabled && af.gender.required)) && !form.gender) {
        out.gender = required("Choose an option.");
      }
    }
    if (name === "measurements") {
      const mf = config.measurements.fields;
      const sizes: [keyof typeof mf, string][] = [
        ["height_cm", "Enter your height."],
        ["bust_cm", "Enter your bust measurement."],
        ["waist_cm", "Enter your waist measurement."],
        ["hips_cm", "Enter your hip measurement."],
      ];
      for (const [key, missing] of sizes) {
        if (!mf[key].enabled) continue;
        const v = f[key].trim();
        if (!v) {
          if (mf[key].required) out[key] = required(missing);
        } else {
          const problem = measurementProblem(key, v);
          if (problem) out[key] = format(problem);
        }
      }
      if (mf.shoe_size.enabled) {
        const v = form.shoe_size.trim();
        if (!v) {
          if (mf.shoe_size.required) out.shoe_size = required("Enter your shoe size.");
        } else if (!isShoeSize(v)) {
          out.shoe_size = format("Enter your shoe size as a number, e.g. 9 or 9.5.");
        }
      }
      if (mf.hair_color.enabled && mf.hair_color.required && !form.hair_color.trim()) {
        out.hair_color = required("Enter your hair colour.");
      }
      if (mf.eye_color.enabled && mf.eye_color.required && !form.eye_color.trim()) {
        out.eye_color = required("Enter your eye colour.");
      }
    }
    if (name === "digis" && config.digis?.required) {
      const min = config.digis?.min || 1;
      const need = min - (digiFiles.length + savedDigiUrls.length);
      if (need > 0) {
        out.digis = required(
          need === min
            ? `Add at least ${min} photo${min !== 1 ? "s" : ""}.`
            : `Add ${need} more photo${need !== 1 ? "s" : ""}. We need at least ${min}.`
        );
      }
    }
    if (name === "portfolio" && config.portfolio?.required && portfolioFiles.length === 0) {
      out.portfolio = required("Add at least one photo.");
    }
    if (name === "self_tape") {
      const v = form.self_tape_url.trim();
      if (!v) {
        if (config.self_tape?.required) out.self_tape_url = required("Add a link to your self tape.");
      } else if (!isLink(normaliseLink(v))) {
        out.self_tape_url = format("That doesn't look like a link. Copy the full address from your browser or the app's Share button.");
      }
    }
    if (name === "previous_work" && config.previous_work?.required && countLinkLines(form.previous_work) === 0) {
      out.previous_work = required(
        form.previous_work.trim()
          ? "We couldn't find a link. Paste one link per line, e.g. https://youtu.be/..."
          : "Add at least one link."
      );
    }
    return out;
  };

  // Registration-only steps still use a step-level message (their fields are
  // looked after separately).
  const STEP_FALLBACK: Record<string, string> = {
    code_of_conduct: "Tick the box to agree to the code of conduct.",
    agreement: "Tick the box and type your full name to sign.",
  };

  /** null when the step is fine, otherwise what to show. */
  const stepProblems = (name: string): { issues: Issues; message: string } | null => {
    const issues = validateStep(name);
    if (Object.keys(issues).length > 0) return { issues, message: "" };
    if (!canProceed(name)) return { issues, message: STEP_FALLBACK[name] ?? "Fill in the fields marked * to continue." };
    return null;
  };

  const getButtonLabel = () => {
    if (step === TOTAL_STEPS) return submitting ? "Submitting..." : isRegistration ? "Submit registration" : "Submit application";
    if (currentStepName === "portfolio" && portfolioFiles.length === 0) return "Skip";
    if (currentStepName === "portfolio_reg" && portfolioFiles.length === 0) return "Skip";
    if (currentStepName === "self_tape" && !config.self_tape?.required && !form.self_tape_url.trim()) return "Skip";
    if (currentStepName === "previous_work" && !config.previous_work?.required && !form.previous_work.trim()) return "Skip";
    if (currentStepName === "code_of_conduct") return "I agree";
    if (currentStepName === "agreement") return "Sign and submit";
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

  const handleSubmit = async () => {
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
        failSubmit(
          `${failed} of ${toUpload.length} photo${toUpload.length !== 1 ? "s" : ""} didn't upload. ` +
            `Check your connection and press Submit again. Photos that did upload won't be sent twice.`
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
          social_tiktok: reg.social_tiktok,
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
        changeStep(steps.indexOf(data.step) + 1);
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

      // If user is signed in, auto-save their profile so they don't need to sign in again.
      // The application has already been received at this point, so a problem
      // here must not show an error (it would make people send it twice).
      if (profileId) try {
        // Check if this is a new profile (first-timer who signed in on welcome step)
        const { data: existingProfile } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", profileId)
          .single();
        const isNewProfile = !existingProfile;

        await supabase.from("profiles").upsert({
          id: profileId,
          email: form.email,
          first_name: form.first_name,
          last_name: form.last_name,
          phone: form.phone,
          instagram: form.instagram,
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
          saved_digis: allDigiUrls,
          updated_at: new Date().toISOString(),
        });

        // Send welcome email for first-time profile creation
        if (isNewProfile) {
          fetch("/api/welcome-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: form.email, first_name: form.first_name }),
          }).catch(() => {});
        }
      } catch (profileErr) {
        console.error("Profile save error:", profileErr);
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
  useEffect(() => {
    if (submitted || (!submitting && !photosAdded)) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [submitting, photosAdded, submitted]);

  // Same for the logo and back links inside the page.
  const guardLeave = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (submitted || (!submitting && !photosAdded)) return;
    e.preventDefault();
    const href = e.currentTarget.getAttribute("href") || "/castings";
    const ok = await confirm(
      submitting
        ? {
            title: "Leave before it's sent?",
            body: `Your ${isRegistration ? "registration" : "application"} is still sending. If you leave now it may not reach us.`,
            confirmLabel: "Leave",
            danger: true,
          }
        : {
            title: "Leave this page?",
            body: "Your answers are saved on this device, but you'll need to add your photos again.",
            confirmLabel: "Leave",
          }
    );
    if (!ok) return;
    if (href.startsWith("/")) router.push(href);
    else window.location.assign(href);
  };

  // ---------- Moving between steps ----------
  //
  // Every step change goes through changeStep, so an old error never follows the
  // person onto the next step. Each new step opens at the top with focus on its
  // heading, so the title and instructions are never hidden under the header and
  // keyboard and screen reader users carry on from the right place.
  const stepRef = useRef<HTMLDivElement>(null);
  const shownStepRef = useRef(step);
  const changeStep = useCallback((next: number) => {
    setError("");
    setFieldErrors({});
    setPreviousWorkHint("");
    setStep(next);
  }, [setPreviousWorkHint]);

  useEffect(() => {
    if (shownStepRef.current === step) return;
    shownStepRef.current = step;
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
    } else {
      document.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
    }
  }, [focusInvalid]);

  // Browser Back and the phone's swipe-back go to the previous step instead of
  // leaving the form. While past step 1 we keep one extra history entry (same URL);
  // Back pops it, we step back one, and put it back if there's still a step to go back to.
  const historyGuardRef = useRef(false);
  const ignorePopRef = useRef(false);
  const liveRef = useRef({ step, submitting, submitted });
  useEffect(() => {
    liveRef.current = { step, submitting, submitted };
  }, [step, submitting, submitted]);

  const formIsOpen = !!job && !jobError && !submitted;
  useEffect(() => {
    if (!formIsOpen) return;
    if (step > 1 && !historyGuardRef.current) {
      window.history.pushState({ npFormStep: true }, "");
      historyGuardRef.current = true;
    }
  }, [step, formIsOpen]);

  useEffect(() => {
    const onPopState = () => {
      if (ignorePopRef.current) {
        ignorePopRef.current = false;
        return;
      }
      if (!historyGuardRef.current) return;
      historyGuardRef.current = false;
      const live = liveRef.current;
      if (live.submitted) return;
      if (live.submitting) {
        // Don't leave the step mid-upload: put the entry straight back.
        window.history.pushState({ npFormStep: true }, "");
        historyGuardRef.current = true;
        return;
      }
      if (live.step > 1) changeStep(live.step - 1);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [changeStep]);

  // Once the application is sent, drop the extra entry so Back leaves normally.
  useEffect(() => {
    if (submitted && historyGuardRef.current) {
      historyGuardRef.current = false;
      ignorePopRef.current = true;
      window.history.back();
    }
  }, [submitted]);

  const goBack = () => {
    const prev = step - 1;
    changeStep(prev);
    if (prev === 1 && historyGuardRef.current) {
      historyGuardRef.current = false;
      ignorePopRef.current = true;
      window.history.back();
    }
  };

  const showProblems = (p: { issues: Issues; message: string }) => {
    setFieldErrors(p.issues);
    setError(p.message);
    setFocusInvalid((n) => n + 1);
  };

  // Continue (button or Enter) checks the step and either moves on or shows
  // what to fix. Submit checks every step first and opens the first one with
  // something missing.
  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    if (step < TOTAL_STEPS) {
      const p = stepProblems(currentStepName);
      if (p) return showProblems(p);
      changeStep(step + 1);
      return;
    }
    for (let i = 0; i < steps.length; i++) {
      const p = stepProblems(steps[i]);
      if (p) {
        if (i + 1 !== step) changeStep(i + 1);
        return showProblems(p);
      }
    }
    handleSubmit();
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
            : `${job.title} is no longer taking applications. We post new castings on Instagram first.`
        }
        primary={{ label: "See open castings", href: "/castings" }}
        secondary={{ label: "Follow @nicepeopleau", href: INSTAGRAM_URL }}
      />
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-white">
        <Image
          src="/nice-people-logo.png"
          alt="Nice People"
          width={135}
          height={60}
          className="mb-6"
          unoptimized
        />
        <h1 className="text-2xl font-semibold text-center mb-3">
          {isRegistration ? "Registration complete!" : "Thanks for applying!"}
        </h1>
        <p className="text-gray-500 text-center max-w-sm">
          {isRegistration
            ? "Welcome to Nice People. We've received your registration and will be in touch shortly."
            : "We've received your submission. If you're selected, we'll be in touch via email or Instagram."}
        </p>

        {!profileId && (
          <div className="mt-8 w-full max-w-sm">
            <p className="text-gray-400 text-xs text-center mb-3">
              Save your details for next time - no re-typing, no re-uploading photos.
            </p>
            <button
              type="button"
              onClick={() => {
                const profileData = {
                  ...form,
                  digis: uploadedDigiUrls,
                };
                localStorage.setItem("np_auth_action", "save_profile");
                localStorage.setItem("np_profile_data", JSON.stringify(profileData));
                if (submissionId) localStorage.setItem("np_submission_id", submissionId);
                supabase.auth.signInWithOAuth({
                  provider: "google",
                  options: { redirectTo: `${window.location.origin}/auth/callback` },
                });
              }}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-full border border-nice-border text-sm font-medium text-gray-600 hover:border-gray-400 hover:text-gray-800 transition-colors"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A11.96 11.96 0 001 12c0 1.94.46 3.77 1.18 5.39l3.66-2.84z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              Save profile with Google
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <FormHeader
        step={step}
        total={TOTAL_STEPS}
        stepName={STEP_TITLES[currentStepName]}
        logoHref={backLink?.href.startsWith("/") ? backLink.href : "/castings"}
        onLogoClick={guardLeave}
      />

      {/* Form */}
      <main id="main" className="max-w-lg mx-auto px-6 py-8">
        <form noValidate onSubmit={onFormSubmit}>
        <fieldset disabled={submitting} className="m-0 min-w-0 border-0 p-0">
        <div key={step} ref={stepRef} className="animate-fade-in">
        {step > 1 && (
          <p className="text-xs text-neutral-500 mb-2">
            Step {step} of {TOTAL_STEPS}
          </p>
        )}
        {/* Welcome Screen */}
        {currentStepName === "welcome" && (
          <div className="space-y-6">
            {(backLink || !isRegistration) && (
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
            <div>
              <h1 className="text-2xl font-semibold">{job.title}</h1>
              {job.description && (
                <p className="text-gray-500 text-sm mt-3">{job.description}</p>
              )}
              {job.shoot_date && (
                <p className="text-gray-400 text-sm mt-3">
                  Shoot date: {new Date(job.shoot_date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}
                </p>
              )}
            </div>
            {job.brief_url && (
              <a
                href={job.brief_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-nice-border text-sm font-medium text-gray-600 hover:border-gray-400 hover:text-gray-800 transition-colors"
              >
                <svg className="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M4 18h12a2 2 0 002-2V6l-4-4H4a2 2 0 00-2 2v12a2 2 0 002 2zm6-10a1 1 0 011 1v4a1 1 0 01-2 0V9a1 1 0 011-1zm0 8a1 1 0 100-2 1 1 0 000 2z" />
                </svg>
                View shoot details
              </a>
            )}

            {!profileId && (
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem("np_auth_action", "autofill");
                  localStorage.setItem("np_auth_return", slug as string);
                  supabase.auth.signInWithOAuth({
                    provider: "google",
                    options: { redirectTo: `${window.location.origin}/auth/callback` },
                  });
                }}
                className="inline-flex items-center gap-2 text-gray-400 text-sm hover:text-gray-600 transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                Been here before? Sign in with Google
              </button>
            )}
          </div>
        )}

        {/* About You */}
        {currentStepName === "about" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">About you</h2>
              <p className="text-gray-400 text-sm">
                Let&apos;s start with the basics.
              </p>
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
                onBlur={() => {
                  const v = normaliseInstagram(form.instagram);
                  if (v !== form.instagram) setForm((prev) => ({ ...prev, instagram: v }));
                }}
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
              <p className="text-gray-400 text-sm">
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
                inputMode="decimal"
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
              <p className="text-gray-400 text-sm">
                Digitals (or &quot;digis&quot;) are simple, unedited photos that show what you
                actually look like. Think of them as your raw reference photos — no
                filters, no heavy makeup, no fancy lighting.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-gray-500 font-medium mb-1.5">What we need:</p>
                <ul className="text-xs text-gray-500 space-y-1">
                  <li>• A clear headshot (face straight on)</li>
                  <li>• A full body shot (head to toe)</li>
                  <li>• A profile shot (side on)</li>
                  <li>• A smile shot</li>
                </ul>
                <p className="text-xs text-gray-400 mt-2">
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
          </div>
        )}

        {/* Portfolio */}
        {currentStepName === "portfolio" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Portfolio</h2>
              <p className="text-gray-400 text-sm">
                Portfolio photos are your best work from previous shoots, campaigns,
                or creative projects. These show us your range and how you look on
                camera in a professional setting.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-gray-500 font-medium mb-1.5">Good examples:</p>
                <ul className="text-xs text-gray-500 space-y-1">
                  <li>• Photos from professional or creative shoots</li>
                  <li>• Campaign or editorial work</li>
                  <li>• Behind-the-scenes or test shoots</li>
                  <li>• Strong self-tapes or content you&apos;re proud of</li>
                </ul>
                <p className="text-xs text-gray-400 mt-2">
                  {config.portfolio?.required
                    ? "At least 1 photo required."
                    : "Don\u0027t have any yet? No worries — skip this step. Your digitals are what matter most."}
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
              <p className="text-gray-400 text-sm">
                These help us build your profile on the Nice People site.
                It&apos;s the first thing clients see when they browse our
                talent, so strong images help you get booked.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-gray-500 font-medium mb-1.5">What qualifies:</p>
                <ul className="text-xs text-gray-500 space-y-1">
                  <li>&bull; Photos taken with a professional camera</li>
                  <li>&bull; Campaign, editorial or test shoot images</li>
                  <li>&bull; Anything shot by a photographer (not phone selfies)</li>
                </ul>
                <p className="text-xs text-gray-500 mt-3">
                  We&apos;d recommend a minimum of 8 uploads.
                </p>
                <p className="text-xs text-gray-400 mt-3">
                  <strong className="text-gray-500">No portfolio yet?</strong>{" "}
                  That&apos;s totally OK, just skip this step. It lets us
                  know to organise some test shoots for you, and it
                  streamlines the process on our end.
                </p>
              </div>
            </div>

            <p className="text-xs text-gray-400">
              Optional &bull; We&apos;d recommend at least 8 &bull; Up to {REG_PORTFOLIO_MAX} photos
            </p>

            <div className="grid grid-cols-2 gap-3">
              {portfolioPreviews.map((preview, i) => (
                <div key={i} className="relative aspect-[3/4] rounded-lg overflow-hidden bg-nice-gray">
                  <img
                    src={preview}
                    alt={`Portfolio ${i + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => removePortfolio(i)}
                    className="absolute top-2 right-2 w-7 h-7 bg-black/60 text-white rounded-full flex items-center justify-center text-sm hover:bg-black/80"
                  >
                    x
                  </button>
                </div>
              ))}

              {portfolioFiles.length < REG_PORTFOLIO_MAX && (
                <button
                  type="button"
                  onClick={() => portfolioInputRef.current?.click()}
                  className="aspect-[3/4] rounded-lg border-2 border-dashed border-nice-border flex flex-col items-center justify-center gap-2 text-gray-400 hover:border-gray-400 hover:text-gray-500 transition-colors"
                >
                  <svg
                    className="w-8 h-8"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M12 4v16m8-8H4"
                    />
                  </svg>
                  <span className="text-xs">Add photo</span>
                </button>
              )}
            </div>

            <input
              ref={portfolioInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePortfolio}
              className="hidden"
            />
          </div>
        )}

        {/* Self Tape */}
        {currentStepName === "self_tape" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Self tape</h2>
              <p className="text-gray-400 text-sm">
                Paste a link to your self tape video. YouTube, Vimeo, Google Drive,
                or any shareable link works.
              </p>
              <div className="mt-3 p-3 bg-nice-gray rounded-lg">
                <p className="text-xs text-gray-500 font-medium mb-1.5">What to include:</p>
                <ol className="text-xs text-gray-500 space-y-1 list-decimal list-inside">
                  <li>Introduce yourself — your name, age, and where you&apos;re based.</li>
                  <li>Tell us about your experience — any shoots, ads, or brands you&apos;ve worked with.</li>
                  <li>If you&apos;re newer to it, just tell us a bit about yourself and why you&apos;re keen.</li>
                </ol>
                <p className="text-xs text-gray-400 mt-2">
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
              <p className="text-gray-400 text-sm">
                Share links to any previous work that&apos;s similar — UGC,
                brand work, anything that shows your style.
              </p>
              <p className="text-xs text-gray-400 mt-2">
                One link per line. YouTube, TikTok, Instagram, Drive, Vimeo
                — anything shareable works.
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
              <p className="text-gray-400 text-sm">
                No experience needed — we just want to know where you&apos;re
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
              <p className="text-gray-400 text-sm">
                We need accurate measurements for client briefs and wardrobe fitting.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Height (cm)"
                type="number"
                value={form.height_cm}
                onChange={(v) => updateForm("height_cm", v)}
                placeholder="e.g. 175"
                required
              />
              <Input
                label="Weight (kg)"
                type="number"
                value={reg.weight}
                onChange={(v) => updateReg("weight", v)}
                placeholder="e.g. 65"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Input
                label="Bust (cm)"
                type="number"
                value={form.bust_cm}
                onChange={(v) => updateForm("bust_cm", v)}
              />
              <Input
                label="Waist (cm)"
                type="number"
                value={form.waist_cm}
                onChange={(v) => updateForm("waist_cm", v)}
              />
              <Input
                label="Hips (cm)"
                type="number"
                value={form.hips_cm}
                onChange={(v) => updateForm("hips_cm", v)}
              />
            </div>

            <Input
              label="Inseam (cm)"
              type="number"
              value={reg.inseam}
              onChange={(v) => updateReg("inseam", v)}
              placeholder="e.g. 80"
            />

            <div className="grid grid-cols-3 gap-3">
              <Input
                label="Pants size"
                value={reg.pants_size}
                onChange={(v) => updateReg("pants_size", v)}
                placeholder="e.g. 30"
              />
              <Input
                label="Top size"
                value={reg.top_size}
                onChange={(v) => updateReg("top_size", v)}
                placeholder="e.g. M"
              />
              <Input
                label="Shoe size (AU)"
                value={form.shoe_size}
                onChange={(v) => updateForm("shoe_size", v)}
                placeholder="e.g. 9"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Hair colour"
                value={form.hair_color}
                onChange={(v) => updateForm("hair_color", v)}
                placeholder="e.g. Brown"
                required
              />
              <div>
                <label className="block text-sm font-medium mb-2 text-gray-700">
                  Hair length
                </label>
                <div className="flex flex-wrap gap-2">
                  {["Short", "Medium", "Long"].map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => updateReg("hair_length", l)}
                      className={`px-3 py-2 rounded-full text-sm border transition-colors ${
                        reg.hair_length === l
                          ? "bg-nice-black text-white border-nice-black"
                          : "border-nice-border text-gray-600 hover:border-gray-400"
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Input
              label="Eye colour"
              value={form.eye_color}
              onChange={(v) => updateForm("eye_color", v)}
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
              <p className="text-gray-400 text-sm">
                Tell us about your experience and how to find you online.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2 text-gray-700">
                Experience level
              </label>
              <div className="space-y-2">
                {[
                  { value: "none", label: "No experience - this is new for me" },
                  { value: "some", label: "A little - done a few shoots or projects" },
                  { value: "experienced", label: "Experienced - regular work in modelling/acting" },
                  { value: "professional", label: "Professional - this is my career" },
                ].map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => updateForm("experience_level", value)}
                    className={`w-full text-left px-4 py-3 rounded-lg border text-sm transition-colors ${
                      form.experience_level === value
                        ? "bg-nice-black text-white border-nice-black"
                        : "border-nice-border text-gray-600 hover:border-gray-400"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <Input
              label="Notable clients or brands"
              value={reg.notable_clients}
              onChange={(v) => updateReg("notable_clients", v)}
              placeholder="e.g. Nike, Bonds, Country Road"
            />

            <Input
              label="Languages spoken"
              value={reg.languages}
              onChange={(v) => updateReg("languages", v)}
              placeholder="e.g. English, Italian"
            />

            <Input
              label="Special talents"
              value={reg.special_talents}
              onChange={(v) => updateReg("special_talents", v)}
              placeholder="e.g. Dancing, surfing, skateboarding"
            />

            <Input
              label="TikTok handle"
              value={reg.social_tiktok}
              onChange={(v) => updateReg("social_tiktok", v)}
              placeholder="@"
            />

            <div>
              <label className="block text-sm font-medium mb-2 text-gray-700">
                Availability
              </label>
              <textarea
                value={reg.availability}
                onChange={(e) => updateReg("availability", e.target.value)}
                placeholder="Any dates you're unavailable, or restrictions on your schedule..."
                rows={3}
                className="w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400 resize-none"
              />
            </div>

            <Input
              label="How did you hear about Nice People?"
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
              <p className="text-gray-400 text-sm">
                Someone we can contact in case of an emergency on set.
              </p>
            </div>

            <Input
              label="Contact name"
              value={reg.emergency_contact_name}
              onChange={(v) => updateReg("emergency_contact_name", v)}
              required
            />

            <Input
              label="Relationship"
              value={reg.emergency_contact_relationship}
              onChange={(v) => updateReg("emergency_contact_relationship", v)}
              placeholder="e.g. Partner, parent, friend"
              required
            />

            <Input
              label="Phone number"
              type="tel"
              value={reg.emergency_contact_phone}
              onChange={(v) => updateReg("emergency_contact_phone", v)}
              required
            />
          </div>
        )}

        {/* Registration: Payment Details */}
        {currentStepName === "payment" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Payment details</h2>
              <p className="text-gray-400 text-sm">
                So we can pay you. These details are kept confidential and only used for payment processing.
              </p>
            </div>

            <Input
              label="ABN"
              value={reg.abn}
              onChange={(v) => updateReg("abn", v)}
              placeholder="11 digit ABN"
            />

            <Input
              label="TFN"
              value={reg.tfn}
              onChange={(v) => updateReg("tfn", v)}
              placeholder="Tax file number"
            />

            <div className="pt-2">
              <p className="text-sm font-medium text-gray-700 mb-3">Bank details</p>
              <div className="space-y-3">
                <Input
                  label="Bank name"
                  value={reg.bank_name}
                  onChange={(v) => updateReg("bank_name", v)}
                  placeholder="e.g. Commonwealth Bank"
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="BSB"
                    value={reg.bank_bsb}
                    onChange={(v) => updateReg("bank_bsb", v)}
                    placeholder="e.g. 063-000"
                    required
                  />
                  <Input
                    label="Account number"
                    value={reg.bank_account}
                    onChange={(v) => updateReg("bank_account", v)}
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
              <p className="text-gray-400 text-sm">
                Please read our code of conduct carefully. By proceeding you agree to uphold these standards.
              </p>
            </div>

            <div className="space-y-5 text-sm text-gray-600 leading-relaxed max-h-[50vh] overflow-y-auto pr-2">
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">1. Punctuality & Reliability</h3>
                <p>Arrive on time to all bookings, call times, castings, and meetings. If unforeseen circumstances arise, communicate with Nice People Management as soon as possible. Repeated tardiness or no-shows may affect future booking opportunities and could result in termination of representation.</p>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">2. Professional Presence</h3>
                <p>You are representing yourself and Nice People Management at every job. Please present yourself in a professional and respectful manner at all times. This includes appropriate grooming and clean digitals.</p>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">3. Clear Communication</h3>
                <p>Respond to calls, texts, and emails from your booker promptly. If you are unavailable for a period, let your booker know in advance. Communication is key to a successful working relationship.</p>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">4. Preparation and Awareness</h3>
                <p>Read and understand your call sheet before arriving on set. Know the location, wardrobe brief, call time, and any special requirements. Being informed shows professionalism and respect for everyone on set.</p>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">5. A Culture of Respect</h3>
                <p>Treat all crew, clients, and fellow talent with kindness and professionalism. Nice People has zero tolerance for discrimination, harassment, or bullying. If you experience or witness inappropriate behaviour on set, please report it to your booker immediately.</p>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-1">6. Your Wellbeing is the Priority</h3>
                <p>You should never feel pressured into anything that makes you uncomfortable. If at any point during a job you feel unsafe or unsure, contact your booker immediately. Your safety comes first, always.</p>
              </div>
            </div>

            <label className="flex items-start gap-3 cursor-pointer pt-2">
              <input
                type="checkbox"
                checked={reg.code_of_conduct_agreed}
                onChange={(e) => updateReg("code_of_conduct_agreed", e.target.checked)}
                className="mt-0.5 w-5 h-5 rounded border-nice-border text-nice-black focus:ring-0 accent-nice-black"
              />
              <span className="text-sm text-gray-700">
                I have read and agree to the Nice People Code of Conduct
              </span>
            </label>
          </div>
        )}

        {/* Registration: Talent Agreement */}
        {currentStepName === "agreement" && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold mb-1">Talent Agreement</h2>
              <p className="text-gray-400 text-sm">
                Please review the agreement below and sign to complete your registration.
              </p>
            </div>

            <div className="border border-nice-border rounded-xl overflow-hidden">
              {/* Document header */}
              <div className="bg-nice-gray px-5 py-4 border-b border-nice-border">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-gray-400 uppercase tracking-wider font-medium">Talent Contract</p>
                    <p className="text-sm font-semibold text-gray-800 mt-0.5">Nice People Talent Agency</p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-gray-400">
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    {AGREEMENT_CLAUSE_COUNT} clauses
                  </div>
                </div>
              </div>

              {/* Document body */}
              <div className="px-5 py-5 max-h-[45vh] overflow-y-auto space-y-5 text-sm text-gray-600 leading-relaxed">
                <div className="text-sm text-gray-700">
                  <p>This agreement is made between:</p>
                  <div className="mt-2 grid grid-cols-2 gap-4">
                    <div className="p-3 bg-nice-gray rounded-lg">
                      <p className="text-xs text-gray-400 mb-1">Performer</p>
                      <p className="font-medium text-gray-800">{form.first_name} {form.last_name}</p>
                    </div>
                    <div className="p-3 bg-nice-gray rounded-lg">
                      <p className="text-xs text-gray-400 mb-1">Representative</p>
                      <p className="font-medium text-gray-800">Nice People Talent Agency</p>
                      <p className="text-xs text-gray-500">{AGENCY_ADDRESS}</p>
                    </div>
                  </div>
                </div>

                {AGREEMENT_CLAUSES.map((clause) => (
                  <div key={clause.number}>
                    <h3 className="font-semibold text-gray-800 mb-1">
                      [{clause.number}] {clause.title}
                    </h3>
                    {clause.blocks.map((block, bi) =>
                      block.kind === "p" ? (
                        <p key={bi} className="mb-1 last:mb-0">
                          {block.text}
                        </p>
                      ) : (
                        <ul key={bi} className="space-y-1 text-gray-500 my-1.5 pl-1">
                          {block.items.map((item, ii) => (
                            <li key={ii}>&bull;&nbsp; {item}</li>
                          ))}
                        </ul>
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Signing area - DocuSign style */}
            <div className="border-2 border-dashed border-nice-border rounded-xl p-5 space-y-5 bg-nice-gray/30">
              <div className="flex items-center gap-2 text-xs text-gray-400 uppercase tracking-wider font-medium">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
                Sign here
              </div>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reg.agreement_signed}
                  onChange={(e) => updateReg("agreement_signed", e.target.checked)}
                  className="mt-0.5 w-5 h-5 rounded border-nice-border text-nice-black focus:ring-0 accent-nice-black"
                />
                <span className="text-sm text-gray-700">
                  I have read and agree to the Nice People Talent Agreement
                </span>
              </label>

              <div>
                <label className="block text-xs text-gray-400 uppercase tracking-wider font-medium mb-2">
                  Full legal name
                </label>
                <input
                  type="text"
                  value={reg.agreement_signature}
                  onChange={(e) => updateReg("agreement_signature", e.target.value)}
                  placeholder="Type your full name to sign"
                  className="w-full px-4 py-4 rounded-lg border-2 border-nice-border bg-white text-lg focus:outline-none focus:border-nice-black transition-colors"
                  style={{ fontFamily: "'Georgia', 'Times New Roman', serif" }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-gray-400 pt-1">
                <span>Date: {new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}</span>
                <span>Electronic signature</span>
              </div>

              {reg.agreement_signed && reg.agreement_signature.trim() && (
                <div className="flex items-center gap-2 text-xs text-green-600 bg-green-50 px-3 py-2 rounded-lg">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Agreement signed by {reg.agreement_signature}
                </div>
              )}
            </div>
          </div>
        )}

        </div>{/* end animate-fade-in */}

        {/* Error */}
        {error && (
          <div role="alert" className="mt-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg">
            {error}
          </div>
        )}

        {/* Navigation */}
        <div className="flex gap-3 mt-8">
          {step > 1 && (
            <button type="button" onClick={goBack} className="btn btn-secondary btn-lg px-6">
              Back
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
