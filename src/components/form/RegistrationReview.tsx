import type { FormState, RegState } from "./formModel";
import { normaliseInstagram, normaliseTiktok } from "./validation";

/*
 * "Check your details" on the Talent Agreement step: a short summary of what
 * the person entered, folded away by default, with Edit on each part that opens
 * that step. Bank numbers only show their last 3 digits. The page keeps it open
 * or folded, so it's still open when the person comes back from an Edit.
 */

const EXPERIENCE: Record<string, string> = {
  none: "No experience",
  some: "A little",
  experienced: "Experienced",
  professional: "Professional",
};

function lastDigits(value: string) {
  const v = value.replace(/\s/g, "");
  return v ? `••••\u00a0${v.slice(-3)}` : "";
}

/** "@mia" however the handle was typed or pasted (it's still sent as typed). */
function handle(value: string, clean: (v: string) => string) {
  const h = clean(value);
  return h ? `@${h}` : "";
}

/** Keeps a phone number on one line. */
function noBreak(value: string) {
  return value.trim().replace(/ /g, "\u00a0");
}

function birthday(iso: string) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
}

function joined(parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" · ");
}

export function RegistrationReview({
  form,
  reg,
  portfolioCount,
  open,
  onOpenChange,
  onEdit,
}: {
  form: FormState;
  reg: RegState;
  portfolioCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens the step with this name. */
  onEdit: (step: string) => void;
}) {
  const tiktok = handle(reg.social_tiktok, normaliseTiktok);
  const rows: { step: string; title: string; lines: string[] }[] = [
    {
      step: "about",
      title: "About you",
      lines: [
        `${form.first_name} ${form.last_name}`.trim(),
        joined([form.email, noBreak(form.phone)]),
        reg.address,
        joined([birthday(form.date_of_birth), form.gender, handle(form.instagram, normaliseInstagram)]),
      ].filter(Boolean),
    },
    {
      step: "measurements_reg",
      title: "Measurements",
      lines: [
        joined([
          form.height_cm && `${form.height_cm}cm tall`,
          reg.weight && `${reg.weight}kg`,
          (form.bust_cm || form.waist_cm || form.hips_cm) &&
            `${form.bust_cm || "–"} / ${form.waist_cm || "–"} / ${form.hips_cm || "–"}`,
        ]),
        joined([form.shoe_size && `Shoe ${form.shoe_size}`, reg.pants_size && `Pants ${reg.pants_size}`, reg.top_size && `Top ${reg.top_size}`]),
        joined([form.hair_color && `${form.hair_color} hair`, reg.hair_length, form.eye_color && `${form.eye_color} eyes`]),
      ].filter(Boolean),
    },
    {
      step: "experience_reg",
      title: "Experience",
      lines: [joined([EXPERIENCE[form.experience_level] ?? form.experience_level, tiktok && `TikTok ${tiktok}`])].filter(Boolean),
    },
    {
      step: "portfolio_reg",
      title: "Portfolio photos",
      lines: [portfolioCount === 0 ? "None yet" : `${portfolioCount} photo${portfolioCount !== 1 ? "s" : ""}`],
    },
    {
      step: "emergency",
      title: "Emergency contact",
      lines: [
        joined([reg.emergency_contact_name, reg.emergency_contact_relationship && `(${reg.emergency_contact_relationship})`]).replace(" · (", " ("),
        noBreak(reg.emergency_contact_phone),
      ].filter(Boolean),
    },
    {
      step: "payment",
      title: "Payment details",
      lines: [
        reg.bank_name,
        joined([reg.bank_bsb && `BSB\u00a0${lastDigits(reg.bank_bsb)}`, reg.bank_account && `Account\u00a0${lastDigits(reg.bank_account)}`]),
        joined([reg.abn && "ABN added", reg.tfn && "TFN added"]),
      ].filter(Boolean),
    },
  ];

  return (
    <details
      open={open}
      onToggle={(e) => onOpenChange(e.currentTarget.open)}
      className="group rounded-xl border border-nice-border"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-nice-black [&::-webkit-details-marker]:hidden">
        Check your details
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-4 w-4 shrink-0 text-neutral-500 transition-transform group-open:rotate-180"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </summary>
      <ul className="divide-y divide-nice-border border-t border-nice-border">
        {rows.map((row) => (
          <li key={row.step} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs text-neutral-500">{row.title}</p>
              {row.lines.map((line, i) => (
                <p key={i} className="mt-0.5 break-words text-sm text-neutral-700">
                  {line}
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onEdit(row.step)}
              data-edit-step={row.step}
              aria-label={`Edit ${row.title.toLowerCase()}`}
              className="btn btn-ghost btn-sm shrink-0"
            >
              Edit
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
