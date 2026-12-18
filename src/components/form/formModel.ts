/*
 * The application form's model: casting settings with their defaults, which
 * steps a casting has, empty answers, and the checks for each step. Kept free
 * of React so saved progress can be checked before it's shown.
 */

import {
  type Issues,
  required,
  format,
  isEmail,
  isPhone,
  isBirthDate,
  measurementProblem,
  withoutUnit,
  isShoeSize,
  normaliseInstagram,
  normaliseLink,
  isLink,
  countLinkLines,
  isBsb,
  isAccountNumber,
  isTfn,
  isAbn,
} from "./validation";

export interface FieldConfig {
  enabled: boolean;
  required: boolean;
}

export interface MeasurementFields {
  height_cm: FieldConfig;
  bust_cm: FieldConfig;
  waist_cm: FieldConfig;
  hips_cm: FieldConfig;
  shoe_size: FieldConfig;
  hair_color: FieldConfig;
  eye_color: FieldConfig;
}

export interface AboutFields {
  phone: FieldConfig;
  instagram: FieldConfig;
  date_of_birth: FieldConfig;
  gender: FieldConfig;
}

export interface AssetConfig {
  digis: { enabled: boolean; required: boolean; min: number; max: number };
  portfolio: { enabled: boolean; required: boolean; max: number };
  self_tape: { enabled: boolean; required: boolean };
  previous_work: { enabled: boolean; required: boolean };
  measurements: { enabled: boolean; fields: MeasurementFields };
  about: { fields: AboutFields };
  experience: { enabled: boolean };
}

export const fc = (enabled = true, required = false): FieldConfig => ({ enabled, required });

export const DEFAULT_ASSET_CONFIG: AssetConfig = {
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

// Talent registration collects a fuller portfolio than a one-off casting
// callout, so it has its own upload cap independent of a job's asset_config.
export const REG_PORTFOLIO_MAX = 15;

/** Today as YYYY-MM-DD in local time, for date fields' max. */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function normalizeField(val: unknown, def: FieldConfig): FieldConfig {
  if (typeof val === "boolean") return { enabled: val, required: false };
  if (val && typeof val === "object") return { enabled: (val as FieldConfig).enabled ?? def.enabled, required: (val as FieldConfig).required ?? def.required };
  return def;
}

/** A casting's saved settings, with defaults filled in for older castings. */
export function buildConfig(rawConfig: unknown): AssetConfig {
  const raw = rawConfig as Record<string, unknown> | null | undefined;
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
}

/** The steps this casting (or registration) has, in order. */
export function buildSteps(config: AssetConfig, isRegistration: boolean): string[] {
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
}

export const EMPTY_FORM = {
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
};
export type FormState = typeof EMPTY_FORM;

export const EMPTY_REG = {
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
};
export type RegState = typeof EMPTY_REG;

const FORM_SIZES = ["height_cm", "bust_cm", "waist_cm", "hips_cm"] as const;

/**
 * The answers with a typed "cm" or "kg" taken off each size, ready to check and
 * send. Pressing Enter in a size field doesn't leave it, so this can't wait for blur.
 */
export function withSizesTidied(form: FormState, reg: RegState) {
  const nextForm = { ...form };
  for (const key of FORM_SIZES) {
    if (typeof form[key] === "string") nextForm[key] = withoutUnit(key, form[key]);
  }
  const nextReg = { ...reg };
  if (typeof reg.weight === "string") nextReg.weight = withoutUnit("weight", reg.weight);
  if (typeof reg.inseam === "string") nextReg.inseam = withoutUnit("inseam", reg.inseam);
  const changed =
    FORM_SIZES.some((key) => nextForm[key] !== form[key]) ||
    nextReg.weight !== reg.weight ||
    nextReg.inseam !== reg.inseam;
  return { form: nextForm, reg: nextReg, changed };
}

export type StepContext = {
  form: FormState;
  reg: RegState;
  config: AssetConfig;
  isRegistration: boolean;
  digiCount: number;
  portfolioCount: number;
};

// The original "can this step move on" rules (required fields only).
function stepComplete(name: string, ctx: StepContext): boolean {
  const { form, reg, config, isRegistration, digiCount, portfolioCount } = ctx;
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
      return digiCount >= (config.digis?.min || 1);
    }
    return true;
  }
  if (name === "portfolio") {
    if (config.portfolio?.required) return portfolioCount > 0;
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
}

// What's wrong with a step, field by field. Only things that can't be right:
// empty required fields and values that aren't an email, phone, date, size or link.
export function validateStepWith(name: string, ctx: StepContext): Issues {
  const { form, reg, config, isRegistration, digiCount, portfolioCount } = ctx;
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
    const need = min - digiCount;
    if (need > 0) {
      out.digis = required(
        need === min
          ? `Add at least ${min} photo${min !== 1 ? "s" : ""}.`
          : `Add ${need} more photo${need !== 1 ? "s" : ""}. We need at least ${min}.`
      );
    }
  }
  if (name === "portfolio" && config.portfolio?.required && portfolioCount === 0) {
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
  if (name === "measurements_reg") {
    const sizes: [string, string, string | null][] = [
      ["height_cm", f.height_cm, "Enter your height."],
      ["weight", reg.weight, null],
      ["bust_cm", f.bust_cm, null],
      ["waist_cm", f.waist_cm, null],
      ["hips_cm", f.hips_cm, null],
      ["inseam", reg.inseam, null],
    ];
    for (const [key, raw, missing] of sizes) {
      const v = (raw ?? "").trim();
      if (!v) {
        if (missing) out[key] = required(missing);
      } else {
        const problem = measurementProblem(key, v);
        if (problem) out[key] = format(problem);
      }
    }
    const shoe = form.shoe_size.trim();
    if (!shoe) out.shoe_size = required("Enter your shoe size.");
    else if (!isShoeSize(shoe)) out.shoe_size = format("Enter your shoe size as a number, e.g. 9 or 9.5.");
    if (!form.hair_color.trim()) out.hair_color = required("Enter your hair colour.");
    if (!form.eye_color.trim()) out.eye_color = required("Enter your eye colour.");
  }
  if (name === "emergency") {
    if (!reg.emergency_contact_name.trim()) out.emergency_contact_name = required("Enter a name.");
    if (!reg.emergency_contact_relationship.trim()) {
      out.emergency_contact_relationship = required("Say how you know them, e.g. parent or partner.");
    }
    const phone = reg.emergency_contact_phone.trim();
    if (!phone) out.emergency_contact_phone = required("Enter their phone number.");
    else if (!isPhone(phone)) out.emergency_contact_phone = format("Check the phone number, e.g. 0412 345 678.");
  }
  if (name === "payment") {
    if (reg.abn.trim() && !isAbn(reg.abn)) out.abn = format("An ABN has 11 digits. Leave it blank if you don't have one.");
    if (reg.tfn.trim() && !isTfn(reg.tfn)) out.tfn = format("A TFN has 8 or 9 digits. Leave it blank if you'd rather not give it now.");
    if (!reg.bank_name.trim()) out.bank_name = required("Enter your bank's name.");
    if (!reg.bank_bsb.trim()) out.bank_bsb = required("Enter your BSB.");
    else if (!isBsb(reg.bank_bsb)) out.bank_bsb = format("A BSB is 6 digits, e.g. 063-000.");
    if (!reg.bank_account.trim()) out.bank_account = required("Enter your account number.");
    else if (!isAccountNumber(reg.bank_account)) out.bank_account = format("Use digits only for the account number.");
  }
  if (name === "code_of_conduct" && !reg.code_of_conduct_agreed) {
    out.code_of_conduct_agreed = required("Tick the box to agree to the Code of Conduct.");
  }
  if (name === "agreement") {
    if (!reg.agreement_signed) out.agreement_signed = required("Tick the box to agree to the Talent Agreement.");
    if (!reg.agreement_signature.trim()) out.agreement_signature = required("Type your full name to sign.");
  }
  if (name === "previous_work" && config.previous_work?.required && countLinkLines(form.previous_work) === 0) {
    out.previous_work = required(
      form.previous_work.trim()
        ? "We couldn't find a link. Paste one link per line, e.g. https://youtu.be/..."
        : "Add at least one link."
    );
  }
  return out;
}

// Registration-only steps still use a step-level message (their fields are
// looked after separately).
const STEP_FALLBACK: Record<string, string> = {
  code_of_conduct: "Tick the box to agree to the code of conduct.",
  agreement: "Tick the box and type your full name to sign.",
};

/** null when the step is fine, otherwise what to show. */
export function stepProblemsWith(name: string, ctx: StepContext): { issues: Issues; message: string } | null {
  const issues = validateStepWith(name, ctx);
  if (Object.keys(issues).length > 0) return { issues, message: "" };
  if (!stepComplete(name, ctx)) return { issues, message: STEP_FALLBACK[name] ?? "Fill in the fields marked * to continue." };
  return null;
}

