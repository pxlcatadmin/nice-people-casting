"use client";

import { useId, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from "react";

/*
 * Fields for the public application and registration form.
 *
 * Every field has a real <label for>, a name and (where it helps) an autocomplete
 * hint, so phones can fill in name, email, phone and birthday, tapping a label
 * focuses its field, and screen readers read the label, "required" and any error.
 *
 * Errors: pass `error` and the field turns red, says why underneath, and is marked
 * aria-invalid so the form can find and focus the first one.
 */

const LABEL = "block text-sm font-medium mb-2 text-neutral-700";

function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-1 text-neutral-500">
      *
    </span>
  );
}

function Message({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  if (error) {
    return (
      <p id={id} className="error-text mt-1.5">
        {error}
      </p>
    );
  }
  if (hint) {
    return (
      <p id={id} className="hint mt-1.5">
        {hint}
      </p>
    );
  }
  return null;
}

function toName(label: string) {
  return label
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function Input({
  label,
  name,
  type = "text",
  value,
  onChange,
  onBlur,
  placeholder,
  required,
  error,
  hint,
  autoComplete,
  inputMode,
  prefix,
  min,
  max,
  maxLength,
  autoCapitalize,
  autoCorrect,
  spellCheck,
  enterKeyHint,
  mask,
}: {
  label: string;
  /** Sent as the field's name; also how autofill recognises it. Defaults to the label. */
  name?: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  autoComplete?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  /** A fixed bit of text inside the field on the left, e.g. "@". Hidden once the value starts with it. */
  prefix?: string;
  min?: string;
  max?: string;
  maxLength?: number;
  autoCapitalize?: string;
  autoCorrect?: string;
  spellCheck?: boolean;
  enterKeyHint?: HTMLAttributes<HTMLInputElement>["enterKeyHint"];
  /**
   * For bank and tax numbers: once the field is left, only the last 3 characters
   * show (•••••• 678). Focusing the field, or Show, brings the full number back.
   */
  mask?: boolean;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  const hasMessage = !!error || !!hint;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const masked = !!mask && !focused && !revealed && value.length > 0;
  // What's typed is kept as typed, so the prefix steps aside when the value
  // already starts with it ("@mia", not "@@mia") or is a pasted link.
  const showPrefix = !!prefix && !value.trimStart().startsWith(prefix) && !value.includes("/");
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
        {required && <RequiredMark />}
      </label>
      <div className={prefix || mask ? "relative" : undefined}>
        {showPrefix && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base sm:text-sm text-neutral-500"
          >
            {prefix}
          </span>
        )}
        <input
          id={id}
          name={name ?? toName(label)}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={mask ? () => setFocused(true) : undefined}
          onBlur={() => {
            if (mask) setFocused(false);
            onBlur?.();
          }}
          placeholder={placeholder}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={hasMessage ? messageId : undefined}
          autoComplete={autoComplete}
          inputMode={inputMode}
          min={min}
          max={max}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          spellCheck={spellCheck}
          enterKeyHint={enterKeyHint}
          className={`field ${showPrefix ? "pl-8" : ""} ${mask ? "pr-16" : ""} ${masked ? "text-transparent" : ""}`}
        />
        {masked && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-4 right-16 flex items-center overflow-hidden whitespace-nowrap text-base sm:text-sm text-nice-black"
          >
            {/* On a narrow field whole dots drop out first (onto a hidden second
                line), so the last 3 digits always show. Laid out right to left:
                the digits come first in the markup and the dots follow. */}
            <span className="flex h-[1lh] min-w-0 flex-row-reverse flex-wrap justify-end overflow-hidden">
              <span className="shrink-0 pl-[0.25em]">{value.replace(/\s/g, "").slice(-3)}</span>
              {Array.from({ length: Math.max(3, value.replace(/\s/g, "").length - 3) }, (_, i) => (
                <span key={i}>•</span>
              ))}
            </span>
          </span>
        )}
        {mask && value.length > 0 && (
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            aria-pressed={revealed}
            aria-label={`${revealed ? "Hide" : "Show"} ${label}`}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md px-2.5 py-2 text-xs font-medium text-neutral-600 hover:text-nice-black"
          >
            {revealed ? "Hide" : "Show"}
          </button>
        )}
      </div>
      <Message id={messageId} error={error} hint={hint} />
    </div>
  );
}

export function TextArea({
  label,
  name,
  value,
  onChange,
  onBlur,
  placeholder,
  required,
  error,
  hint,
  rows = 4,
  inputMode,
  autoCapitalize,
  autoCorrect,
  spellCheck,
}: {
  label: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  rows?: number;
  inputMode?: HTMLAttributes<HTMLTextAreaElement>["inputMode"];
  autoCapitalize?: string;
  autoCorrect?: string;
  spellCheck?: boolean;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  const hasMessage = !!error || !!hint;
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
        {required && <RequiredMark />}
      </label>
      <textarea
        id={id}
        name={name ?? toName(label)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        rows={rows}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={hasMessage ? messageId : undefined}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        className="field resize-none"
      />
      <Message id={messageId} error={error} hint={hint} />
    </div>
  );
}

/**
 * A set of options where exactly one can be picked: pills ("chip") or full-width rows ("card").
 * Works as a radio group: Tab lands on the picked option, the arrow keys move and pick.
 */
export function ChoiceGroup({
  label,
  options,
  value,
  onChange,
  variant = "chip",
  required,
  error,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  variant?: "chip" | "card";
  required?: boolean;
  error?: string;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const messageId = `${id}-msg`;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.findIndex((o) => o.value === value);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
    const backward = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (!forward && !backward) return;
    e.preventDefault();
    const next = (index + (forward ? 1 : -1) + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  const base =
    variant === "chip"
      ? "px-4 py-2.5 rounded-full text-sm border transition-colors"
      : "w-full text-left px-4 py-3 rounded-lg border text-sm transition-colors";

  return (
    <div>
      <p id={labelId} className={LABEL}>
        {label}
        {required && <RequiredMark />}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? messageId : undefined}
        className={variant === "chip" ? "flex flex-wrap gap-2" : "space-y-2"}
      >
        {options.map((o, i) => {
          const checked = o.value === value;
          return (
            <button
              key={o.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              // Only one option is a Tab stop: the picked one, or the first if none is.
              tabIndex={checked || (selected === -1 && i === 0) ? 0 : -1}
              data-invalid={error && i === 0 ? "true" : undefined}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`${base} ${
                checked
                  ? "bg-nice-black text-white border-nice-black"
                  : error
                    ? "border-red-300 text-neutral-600 hover:border-neutral-400"
                    : "border-nice-border text-neutral-600 hover:border-neutral-400"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {error && (
        <p id={messageId} className="error-text mt-1.5">
          {error}
        </p>
      )}
    </div>
  );
}

/** A tick box with its sentence as the label, and room for an error under it. */
export function Checkbox({
  label,
  name,
  checked,
  onChange,
  error,
}: {
  label: ReactNode;
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  return (
    <div>
      <label htmlFor={id} className="flex items-start gap-3 cursor-pointer">
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? messageId : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-nice-border accent-nice-black"
        />
        <span className="text-sm text-neutral-700">{label}</span>
      </label>
      {error && (
        <p id={messageId} className="error-text mt-1.5 pl-8">
          {error}
        </p>
      )}
    </div>
  );
}
