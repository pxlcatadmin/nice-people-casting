/**
 * What a casting's application form asks for (jobs.asset_config).
 * Shared by the castings list (client) and /api/admin/jobs (server), so keep it
 * free of React and browser-only code.
 */

export interface FieldConfig {
  enabled: boolean;
  required: boolean;
}

export interface AssetConfig {
  digis: { enabled: boolean; required: boolean; min: number; max: number };
  portfolio: { enabled: boolean; required: boolean; max: number };
  self_tape: { enabled: boolean; required: boolean };
  previous_work: { enabled: boolean; required: boolean };
  measurements: {
    enabled: boolean;
    fields: {
      height_cm: FieldConfig;
      bust_cm: FieldConfig;
      waist_cm: FieldConfig;
      hips_cm: FieldConfig;
      shoe_size: FieldConfig;
      hair_color: FieldConfig;
      eye_color: FieldConfig;
    };
  };
  about: {
    fields: {
      phone: FieldConfig;
      instagram: FieldConfig;
      date_of_birth: FieldConfig;
      gender: FieldConfig;
    };
  };
  experience: { enabled: boolean };
}

const f = (enabled = true, required = false): FieldConfig => ({ enabled, required });

export const DEFAULT_ASSET_CONFIG: AssetConfig = {
  digis: { enabled: true, required: true, min: 4, max: 8 },
  portfolio: { enabled: true, required: false, max: 10 },
  self_tape: { enabled: false, required: false },
  previous_work: { enabled: false, required: false },
  measurements: {
    enabled: true,
    fields: { height_cm: f(), bust_cm: f(), waist_cm: f(), hips_cm: f(), shoe_size: f(), hair_color: f(), eye_color: f() },
  },
  about: {
    fields: { phone: f(), instagram: f(), date_of_birth: f(), gender: f() },
  },
  experience: { enabled: true },
};

// Normalize a field value - handles backward compat with old boolean format
function normalizeField(val: unknown, def: FieldConfig): FieldConfig {
  if (typeof val === "boolean") return { enabled: val, required: false };
  if (val && typeof val === "object") return { enabled: (val as FieldConfig).enabled ?? def.enabled, required: (val as FieldConfig).required ?? def.required };
  return def;
}

// Merge partial config from DB with defaults for backward compat
export function mergeConfig(raw: unknown): AssetConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_ASSET_CONFIG;
  const r = raw as Partial<AssetConfig>;
  const rawMF = (r.measurements as Record<string, unknown> | undefined)?.fields as Record<string, unknown> | undefined;
  const rawAF = (r.about as Record<string, unknown> | undefined)?.fields as Record<string, unknown> | undefined;
  const mf = DEFAULT_ASSET_CONFIG.measurements.fields;
  const af = DEFAULT_ASSET_CONFIG.about.fields;
  return {
    digis: { ...DEFAULT_ASSET_CONFIG.digis, ...r.digis },
    portfolio: { ...DEFAULT_ASSET_CONFIG.portfolio, ...r.portfolio },
    self_tape: { ...DEFAULT_ASSET_CONFIG.self_tape, ...r.self_tape },
    previous_work: { ...DEFAULT_ASSET_CONFIG.previous_work, ...r.previous_work },
    measurements: {
      enabled: (r.measurements as { enabled?: boolean } | undefined)?.enabled ?? true,
      fields: {
        height_cm: normalizeField(rawMF?.height_cm, mf.height_cm),
        bust_cm: normalizeField(rawMF?.bust_cm, mf.bust_cm),
        waist_cm: normalizeField(rawMF?.waist_cm, mf.waist_cm),
        hips_cm: normalizeField(rawMF?.hips_cm, mf.hips_cm),
        shoe_size: normalizeField(rawMF?.shoe_size, mf.shoe_size),
        hair_color: normalizeField(rawMF?.hair_color, mf.hair_color),
        eye_color: normalizeField(rawMF?.eye_color, mf.eye_color),
      },
    },
    about: {
      fields: {
        phone: normalizeField(rawAF?.phone, af.phone),
        instagram: normalizeField(rawAF?.instagram, af.instagram),
        date_of_birth: normalizeField(rawAF?.date_of_birth, af.date_of_birth),
        gender: normalizeField(rawAF?.gender, af.gender),
      },
    },
    experience: { enabled: (r.experience as { enabled?: boolean } | undefined)?.enabled ?? true },
  };
}

/** Photo counts the form can ask for. */
export const PHOTO_LIMIT = { min: 1, max: 20 };

const inRange = (n: unknown) => Number.isInteger(n) && (n as number) >= PHOTO_LIMIT.min && (n as number) <= PHOTO_LIMIT.max;

/** What's wrong with the Digitals counts, said next to them, or null. */
export function digisError(config: AssetConfig): string | null {
  const { digis } = config;
  if (!digis.enabled) return null;
  if (!inRange(digis.min) || !inRange(digis.max)) return `Choose between ${PHOTO_LIMIT.min} and ${PHOTO_LIMIT.max} photos.`;
  if (digis.min > digis.max) return "The minimum can't be more than the maximum.";
  return null;
}

/** What's wrong with the Portfolio count, said next to it, or null. */
export function portfolioError(config: AssetConfig): string | null {
  const { portfolio } = config;
  if (portfolio.enabled && !inRange(portfolio.max)) return `Choose between ${PHOTO_LIMIT.min} and ${PHOTO_LIMIT.max} photos.`;
  return null;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Why this config can't be saved, in words for the admin, or null if it's fine.
 * Used by the casting dialogs (to block Save) and the jobs API (to refuse bad data),
 * so a casting can never ask for more photos than it accepts.
 */
export function assetConfigError(config: AssetConfig): string | null {
  const digis = digisError(config);
  if (digis) return `Digitals: ${lowerFirst(digis)}`;
  const portfolio = portfolioError(config);
  if (portfolio) return `Portfolio: ${lowerFirst(portfolio)}`;
  return null;
}
