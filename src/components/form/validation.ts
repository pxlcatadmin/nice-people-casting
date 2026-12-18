/*
 * Checks for the public application and registration form.
 * They only catch values that can't be right (an email without a domain, a
 * height of 9999). They never make an optional field required.
 */

export type Issue = { message: string; kind: "required" | "format" };
export type Issues = Record<string, Issue>;

export const required = (message: string): Issue => ({ message, kind: "required" });
export const format = (message: string): Issue => ({ message, kind: "format" });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isEmail(value: string) {
  return EMAIL.test(value.trim());
}

/** Digits, spaces, brackets, dashes and a leading +, with 8 to 15 digits. */
export function isPhone(value: string) {
  const v = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 8 && digits <= 15;
}

/** A real date between 1920 and today. */
export function isBirthDate(value: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00");
  if (Number.isNaN(d.getTime())) return false;
  return value >= "1920-01-01" && value <= today;
}

/** Ranges wide enough for anyone real, child or adult. */
const MEASUREMENT_RANGE: Record<string, [number, number]> = {
  height_cm: [50, 250],
  bust_cm: [30, 200],
  waist_cm: [30, 200],
  hips_cm: [30, 200],
  weight: [20, 250],
  inseam: [30, 130],
};

const MEASUREMENT_HINT: Record<string, string> = {
  height_cm: "Height is in cm, e.g. 175.",
  bust_cm: "Bust is in cm, e.g. 86.",
  waist_cm: "Waist is in cm, e.g. 70.",
  hips_cm: "Hips are in cm, e.g. 92.",
  weight: "Weight is in kg, e.g. 65.",
  inseam: "Inseam is in cm, e.g. 80.",
};

/**
 * "172 cm" becomes "172" and "65kg" becomes "65". The label already gives the
 * unit, so a typed one is dropped rather than treated as a mistake. A decimal
 * comma, as some phone keypads type it, becomes a point: "65,5" is saved as "65.5".
 */
export function withoutUnit(key: string, value: string) {
  const unit = key === "weight" ? /\s*kgs?\.?$/i : /\s*cms?\.?$/i;
  return value.trim().replace(unit, "").replace(/^(\d+),(\d+)$/, "$1.$2");
}

/** null when fine, otherwise what to say. Empty is fine here; required is checked separately. */
export function measurementProblem(key: keyof typeof MEASUREMENT_RANGE | string, value: string): string | null {
  const v = withoutUnit(key, value);
  if (!v) return null;
  const range = MEASUREMENT_RANGE[key];
  if (!range) return null;
  if (!/^\d+([.,]\d+)?$/.test(v)) return MEASUREMENT_HINT[key];
  const n = parseFloat(v.replace(",", "."));
  if (n < range[0] || n > range[1]) return MEASUREMENT_HINT[key];
  return null;
}

/** Shoe sizes are free text ("9", "9.5", "38 EU"), but need a number in them. */
export function isShoeSize(value: string) {
  return /\d/.test(value);
}

/**
 * "@mia.chen", "instagram.com/mia.chen/" and "mia.chen" all become "mia.chen".
 * For checking and showing only: the handle is sent exactly as it was typed.
 */
export function normaliseInstagram(value: string) {
  return value
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^(www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@+/, "");
}

/** The same for TikTok: "@mia", "tiktok.com/@mia" and "mia" all become "mia". Showing only. */
export function normaliseTiktok(value: string) {
  return value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?tiktok\.com\/@?/i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@+/, "");
}

/** Adds https:// to "youtu.be/abc" so a pasted link without it still works. */
export function normaliseLink(value: string) {
  const v = value.trim();
  if (!v) return v;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[^\s]+\.[^\s]{2,}/.test(v) && !/\s/.test(v)) return `https://${v}`;
  return v;
}

export function isLink(value: string) {
  const v = value.trim();
  if (!v || /\s/.test(v)) return false;
  try {
    const url = new URL(v);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}

/** For "one link per line" boxes: the non-empty lines, each with https:// added where it's missing. */
export function normaliseLinkLines(text: string) {
  return text
    .split("\n")
    .map((line) => normaliseLink(line))
    .join("\n");
}

/** Line numbers (1-based, counting only filled lines) that don't look like links. */
export function nonLinkLines(text: string) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => (isLink(normaliseLink(line)) ? 0 : i + 1))
    .filter(Boolean);
}

export function countLinkLines(text: string) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && isLink(normaliseLink(l))).length;
}

/** Digits only, ignoring spaces and dashes people type to group them. */
export function digitsOf(value: string) {
  return value.replace(/[\s-]/g, "");
}

/** An Australian BSB: 6 digits, typed as 063000, 063-000 or 063 000. */
export function isBsb(value: string) {
  return /^\d{6}$/.test(digitsOf(value));
}

/** A bank account number: digits only, 5 to 10 of them. */
export function isAccountNumber(value: string) {
  return /^\d{5,10}$/.test(digitsOf(value));
}

/** A tax file number has 8 or 9 digits. */
export function isTfn(value: string) {
  return /^\d{8,9}$/.test(digitsOf(value));
}

/** An ABN has 11 digits. */
export function isAbn(value: string) {
  return /^\d{11}$/.test(digitsOf(value));
}
