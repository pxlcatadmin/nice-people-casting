"use client";

import { useId, useState, type ReactNode } from "react";
import { PHOTO_LIMIT, digisError, portfolioError, type AssetConfig, type FieldConfig } from "./assetConfig";

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

/**
 * An on/off switch: a real checkbox (role="switch") inside a label, so the whole
 * row toggles it, Space works, and screen readers hear "Phone, switch, on".
 */
function Switch({
  checked,
  onChange,
  children,
  strong,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <label className="relative flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 sm:min-h-8">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="relative h-5 w-9 shrink-0 rounded-full bg-neutral-200 transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:content-[''] peer-checked:bg-nice-black peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-nice-black motion-reduce:transition-none motion-reduce:after:transition-none"
      />
      <span
        className={`min-w-0 truncate text-sm ${strong ? "font-medium" : ""} ${
          checked ? "text-nice-black" : "text-neutral-500"
        }`}
      >
        {children}
      </span>
    </label>
  );
}

function RequiredBox({ checked, onChange, what }: { checked: boolean; onChange: (v: boolean) => void; what: string }) {
  return (
    <label className="flex min-h-10 shrink-0 cursor-pointer items-center gap-2 pl-2 text-[13px] text-neutral-600 sm:min-h-8">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={`${what} required`}
        className="size-4 cursor-pointer rounded accent-nice-black"
      />
      Required
    </label>
  );
}

/**
 * A small whole-number box. What you type stays as typed (even empty) until you
 * leave the field; then it's kept between the limits, or put back if it isn't a number.
 */
function CountInput({
  label,
  value,
  onChange,
  onBlur,
  invalid,
  describedBy,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  /** After the box has tidied its value. */
  onBlur?: () => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    // The value changed from outside (e.g. Clear form): show it.
    setShown(value);
    setDraft(String(value));
  }

  const clamp = (n: number) => Math.min(PHOTO_LIMIT.max, Math.max(PHOTO_LIMIT.min, n));

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[13px] text-neutral-600">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={draft}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? describedBy : undefined}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
          setDraft(raw);
          const n = parseInt(raw, 10);
          if (!Number.isNaN(n) && n >= PHOTO_LIMIT.min && n <= PHOTO_LIMIT.max) {
            setShown(n);
            onChange(n);
          }
        }}
        onBlur={() => {
          const n = parseInt(draft, 10);
          const next = Number.isNaN(n) ? value : clamp(n);
          setDraft(String(next));
          if (next !== value) {
            setShown(next);
            onChange(next);
          }
          onBlur?.();
        }}
        className="field field-sm w-14 px-2 text-center tabular-nums"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Layout pieces                                                       */
/* ------------------------------------------------------------------ */

function Section({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-nice-border px-3 py-1 sm:px-4 sm:py-2">{children}</div>;
}

function FieldRows({
  fields,
  labels,
  onChange,
}: {
  fields: Record<string, FieldConfig>;
  labels: Record<string, string>;
  onChange: (key: string, field: FieldConfig) => void;
}) {
  return (
    <ul>
      {Object.entries(labels).map(([key, label]) => {
        const field = fields[key];
        return (
          <li key={key} className="flex items-center justify-between gap-2">
            <Switch checked={field.enabled} onChange={(enabled) => onChange(key, { ...field, enabled })}>
              {label}
            </Switch>
            {field.enabled && (
              <RequiredBox checked={field.required} what={label} onChange={(required) => onChange(key, { ...field, required })} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

const ABOUT_LABELS = { phone: "Phone", instagram: "Instagram", date_of_birth: "Date of birth", gender: "Gender" };
const MEASUREMENT_LABELS = {
  height_cm: "Height",
  bust_cm: "Bust",
  waist_cm: "Waist",
  hips_cm: "Hips",
  shoe_size: "Shoe size",
  hair_color: "Hair colour",
  eye_color: "Eye colour",
};

/** Indented detail under a section's switch (lines up with the label, not the switch). */
function Detail({ children }: { children: ReactNode }) {
  return <div className="pb-2 pl-12">{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

/**
 * A count problem is said once, next to the boxes, when you leave them (so typing
 * "12" never flags the "1" on the way) or when the dialog is saved (`showErrors`).
 * Once it's fixed it goes straight away.
 */
function useCountProblem(problem: string | null, showErrors: boolean) {
  const [left, setLeft] = useState(false);
  if (!problem && left) setLeft(false);
  return { shown: problem && (left || showErrors) ? problem : null, onBlur: () => setLeft(true) };
}

/** What the application form asks for. */
export function AssetConfigEditor({
  config,
  onChange,
  showErrors = false,
}: {
  config: AssetConfig;
  onChange: (config: AssetConfig) => void;
  /** Saving was tried: show any count problem now. */
  showErrors?: boolean;
}) {
  const digisErrorId = useId();
  const portfolioErrorId = useId();
  const { about, measurements, digis, portfolio, self_tape, previous_work, experience } = config;
  const digisProblem = useCountProblem(digisError(config), showErrors);
  const portfolioProblem = useCountProblem(portfolioError(config), showErrors);

  return (
    <fieldset className="space-y-5">
      <legend className="sr-only">What the application form asks for</legend>

      <div>
        <h3 className="label">About you</h3>
        <Section>
          <p className="hint pt-2 pb-1">Name and email are always required.</p>
          <FieldRows
            fields={about.fields}
            labels={ABOUT_LABELS}
            onChange={(key, field) => onChange({ ...config, about: { fields: { ...about.fields, [key]: field } } })}
          />
        </Section>
      </div>

      <div>
        <h3 className="label">Form sections</h3>
        <div className="space-y-2">
          <Section>
            <Switch strong checked={measurements.enabled} onChange={(enabled) => onChange({ ...config, measurements: { ...measurements, enabled } })}>
              Measurements
            </Switch>
            {measurements.enabled && (
              <div className="pb-1 pl-12">
                <FieldRows
                  fields={measurements.fields}
                  labels={MEASUREMENT_LABELS}
                  onChange={(key, field) =>
                    onChange({ ...config, measurements: { ...measurements, fields: { ...measurements.fields, [key]: field } } })
                  }
                />
              </div>
            )}
          </Section>

          <Section>
            <div className="flex items-center justify-between gap-2">
              <Switch strong checked={digis.enabled} onChange={(enabled) => onChange({ ...config, digis: { ...digis, enabled } })}>
                Digitals
              </Switch>
              {digis.enabled && (
                <RequiredBox checked={digis.required} what="Digitals" onChange={(required) => onChange({ ...config, digis: { ...digis, required } })} />
              )}
            </div>
            {digis.enabled && (
              <Detail>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <CountInput
                    label="Min"
                    value={digis.min}
                    invalid={!!digisProblem.shown}
                    describedBy={digisErrorId}
                    onBlur={digisProblem.onBlur}
                    onChange={(min) => onChange({ ...config, digis: { ...digis, min } })}
                  />
                  <CountInput
                    label="Max"
                    value={digis.max}
                    invalid={!!digisProblem.shown}
                    describedBy={digisErrorId}
                    onBlur={digisProblem.onBlur}
                    onChange={(max) => onChange({ ...config, digis: { ...digis, max } })}
                  />
                </div>
                {digisProblem.shown ? (
                  <p id={digisErrorId} role="alert" className="error-text mt-1.5 text-[13px]">
                    {digisProblem.shown}
                  </p>
                ) : (
                  <p className="hint mt-1.5">
                    {digis.required ? `Applicants upload ${digis.min} to ${digis.max} photos.` : `Optional, up to ${digis.max} photos.`}
                  </p>
                )}
              </Detail>
            )}
          </Section>

          <Section>
            <div className="flex items-center justify-between gap-2">
              <Switch strong checked={portfolio.enabled} onChange={(enabled) => onChange({ ...config, portfolio: { ...portfolio, enabled } })}>
                Portfolio
              </Switch>
              {portfolio.enabled && (
                <RequiredBox checked={portfolio.required} what="Portfolio" onChange={(required) => onChange({ ...config, portfolio: { ...portfolio, required } })} />
              )}
            </div>
            {portfolio.enabled && (
              <Detail>
                <CountInput
                  label="Max"
                  value={portfolio.max}
                  invalid={!!portfolioProblem.shown}
                  describedBy={portfolioErrorId}
                  onBlur={portfolioProblem.onBlur}
                  onChange={(max) => onChange({ ...config, portfolio: { ...portfolio, max } })}
                />
                {portfolioProblem.shown && (
                  <p id={portfolioErrorId} role="alert" className="error-text mt-1.5 text-[13px]">
                    {portfolioProblem.shown}
                  </p>
                )}
              </Detail>
            )}
          </Section>

          <Section>
            <div className="flex items-center justify-between gap-2">
              <Switch strong checked={self_tape.enabled} onChange={(enabled) => onChange({ ...config, self_tape: { ...self_tape, enabled } })}>
                Self tape
              </Switch>
              {self_tape.enabled && (
                <RequiredBox checked={self_tape.required} what="Self tape" onChange={(required) => onChange({ ...config, self_tape: { ...self_tape, required } })} />
              )}
            </div>
            {self_tape.enabled && (
              <Detail>
                <p className="hint">Applicants paste a link (YouTube, Vimeo, Google Drive and so on).</p>
              </Detail>
            )}
          </Section>

          <Section>
            <div className="flex items-center justify-between gap-2">
              <Switch strong checked={previous_work.enabled} onChange={(enabled) => onChange({ ...config, previous_work: { ...previous_work, enabled } })}>
                Previous work
              </Switch>
              {previous_work.enabled && (
                <RequiredBox
                  checked={previous_work.required}
                  what="Previous work"
                  onChange={(required) => onChange({ ...config, previous_work: { ...previous_work, required } })}
                />
              )}
            </div>
            {previous_work.enabled && (
              <Detail>
                <p className="hint">Applicants paste links to past work, one per line.</p>
              </Detail>
            )}
          </Section>

          <Section>
            <Switch strong checked={experience.enabled} onChange={(enabled) => onChange({ ...config, experience: { enabled } })}>
              Experience
            </Switch>
            {experience.enabled && (
              <Detail>
                <p className="hint">Applicants say how much experience they have and can add a note.</p>
              </Detail>
            )}
          </Section>
        </div>
      </div>
    </fieldset>
  );
}
