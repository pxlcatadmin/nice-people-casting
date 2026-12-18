/**
 * Small shared helpers for the Website board: dates, counts, overdue rules,
 * measurement units, and turning server errors into one plain sentence.
 */

export interface Measurements {
  height?: string; chest?: string; waist?: string; hips?: string;
  shoe?: string; hair?: string; eyes?: string;
}
export interface Model {
  name: string;
  full_name: string;
  photos: string[];
  measurements?: Measurements;
  last_check_in?: string;
  last_test_shoot?: string;
}
export interface Manifest {
  version: number;
  published_version?: number;
  board: string[];
  waiting?: string[];
  dismissed?: string[];
  models: Record<string, Model>;
}

export type DateField = "last_check_in" | "last_test_shoot";

/**
 * When something counts as overdue. These two numbers are the whole rule:
 * never shot with us, or shot longer ago than this. No grace period, and no
 * score, because a score needs a legend and hides the reason.
 */
export const CHECK_IN_DAYS = 30;      // spoken to them this recently, or they have gone quiet
export const TEST_SHOOT_DAYS = 180;   // shot this recently, or they are due another

/** Local calendar date as YYYY-MM-DD (not UTC, so "today" is today in Melbourne). */
function isoLocal(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
export const today = () => isoLocal(new Date());
export const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoLocal(d);
};
export const daysSince = (d?: string) =>
  d ? Math.floor((Date.now() - new Date(d + "T00:00:00").getTime()) / 86400000) : null;

/** "12d" / "3mo" / "never": short enough to sit in a list without shouting. */
export function ago(d?: string) {
  const n = daysSince(d);
  if (n === null) return "never";
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 31) return `${n}d`;
  if (n < 365) return `${Math.round(n / 30)}mo`;
  return `${Math.floor(n / 365)}y`;
}

/** "today" and "yesterday" already read as time, the rest need "ago". */
export function withAgo(d?: string) {
  const t = ago(d);
  return t === "today" || t === "yesterday" || t === "never" ? t : `${t} ago`;
}

/** "3 Dec 2026" */
export function longDate(d?: string) {
  if (!d) return "";
  return new Date(d + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Two states, straight out of how Joel actually describes people: they have
 * either never shot with us, or they shot a while back and are due another.
 */
export function needsTestShoot(m: Model) {
  const since = daysSince(m.last_test_shoot);
  return since === null || since > TEST_SHOOT_DAYS;
}

/** Never having LOGGED a check-in is missing data, not neglect, so it stays quiet. */
export function goneQuiet(m: Model) {
  const n = daysSince(m.last_check_in);
  return n !== null && n > CHECK_IN_DAYS;
}

export const needsAttention = (m?: Model) => !!m && (needsTestShoot(m) || goneQuiet(m));

/** The fields the public profile shows, in the order it shows them. */
export const MEASUREMENT_FIELDS: {
  key: keyof Measurements;
  label: string;
  hint: string;
  cm?: boolean;
  numeric?: boolean;
}[] = [
  { key: "height", label: "Height", hint: "177", cm: true, numeric: true },
  { key: "chest", label: "Chest", hint: "83", cm: true, numeric: true },
  { key: "waist", label: "Waist", hint: "62", cm: true, numeric: true },
  { key: "hips", label: "Hips", hint: "85", cm: true, numeric: true },
  // a full keyboard: sizes are often "6.5/7" or "7-8", which a number pad can't type
  { key: "shoe", label: "Shoe", hint: "9" },
  { key: "hair", label: "Hair", hint: "blonde" },
  { key: "eyes", label: "Eyes", hint: "blue" },
];

const PLAIN_NUMBER = /^\d{1,3}(?:[.,]\d{1,2})?$/;

/** "165cm", "165 cm" and "165" all become "165" for the editor; anything else is left alone. */
export function stripCm(v?: string) {
  const t = (v || "").trim();
  const m = t.match(/^(\d{1,3}(?:[.,]\d{1,2})?)\s*cm$/i);
  return m ? m[1] : t;
}

/** A bare number in a cm field gets "cm" added, so the site never mixes "81" and "81cm". */
export function withCm(v?: string) {
  const t = stripCm(v);
  return PLAIN_NUMBER.test(t) ? `${t.replace(",", ".")}cm` : t;
}

/** True when the field holds a plain number (or nothing), so a "cm" suffix makes sense. */
export const looksNumeric = (v?: string) => !(v || "").trim() || PLAIN_NUMBER.test((v || "").trim());

/**
 * What the public site is built from: the live order, and each live person's
 * name, details and photos. Internal dates and Pending people are not in it,
 * so stamping "spoke today" doesn't make the site look out of date.
 */
export function publicFingerprint(m: Manifest) {
  return JSON.stringify(
    m.board.map((slug) => {
      const p = m.models[slug];
      if (!p) return [slug];
      const meas = p.measurements || {};
      return [
        slug,
        p.full_name || slug,
        MEASUREMENT_FIELDS.map((f) => meas[f.key] || ""),
        p.photos,
      ];
    })
  );
}

/** True when the message reads like raw database or HTTP text, not a sentence for a person. */
export function looksTechnical(msg?: string) {
  if (!msg) return true;
  return /relation |does not exist|\bfakebase\b|XX\d{3}|\{"|https?:\/\/|\(\d{3}\)|Could not (read|save) the board:|JWT|PGRST|violates|ECONN|fetch failed/i.test(msg);
}
