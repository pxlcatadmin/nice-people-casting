"use client";

import { useState } from "react";
import { AdminLink } from "@/components/AdminNav";
import {
  experienceLabel,
  formatDay,
  formatDob,
  linkify,
  shortUrl,
  type Submission,
} from "./model";

/** Black, underlined, opens in a new tab. The one link style in the panel. */
export function OutLink({ href, children, title }: { href: string; children: React.ReactNode; title?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className="text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black"
    >
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium text-nice-black">{title}</h3>
      <dl className="space-y-1.5">{children}</dl>
    </section>
  );
}

/** Label on the left, value on the right; long values wrap instead of colliding. */
export function DetailRow({
  label,
  value,
  breakAll,
}: {
  label: string;
  value: React.ReactNode;
  /** For emails and links: break anywhere so they never overflow. */
  breakAll?: boolean;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-neutral-500">{label}</dt>
      <dd className={`min-w-0 text-right text-neutral-800 ${breakAll ? "break-all" : "break-words"}`}>{value}</dd>
    </div>
  );
}

const cm = (n: number | null) => (n ? `${n}cm` : "");
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** "••• 789" with the real value one click away. */
function Masked({ value, shown }: { value: string; shown: boolean }) {
  if (!value) return null;
  if (shown) return <span className="tabular-nums">{value}</span>;
  const tail = value.replace(/\s/g, "").slice(-3);
  return (
    <span className="tabular-nums text-neutral-500">
      <span aria-hidden="true">••• </span>
      <span className="sr-only">Hidden, ends in </span>
      {tail}
    </span>
  );
}

/** Signed, code of conduct, and where to set them up. Registrations only. */
export function RegistrationSummary({ s }: { s: Submission }) {
  const r = s.registration_data ?? {};
  const signed = !!r.agreement_signed;
  const signedAt = str(r.agreement_signed_at);
  const conduct = !!r.code_of_conduct_agreed;
  return (
    <div className="mt-4 rounded-xl border border-nice-border bg-neutral-50 px-4 py-3 text-sm">
      <ul className="space-y-1">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${signed ? "bg-nice-green" : "bg-neutral-300"}`} />
          {signed ? `Signed ${signedAt ? formatDay(signedAt) : ""}`.trim() : "Agreement not signed yet"}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${conduct ? "bg-nice-green" : "bg-neutral-300"}`} />
          {conduct ? "Code of conduct agreed" : "Code of conduct not agreed"}
        </li>
      </ul>
      {/* Like the admin tabs: asks before leaving a note that isn't saved yet. */}
      <AdminLink href="/admin/website" className="mt-2 inline-block text-nice-black underline decoration-neutral-300 underline-offset-2 hover:decoration-nice-black">
        Set up on website →
      </AdminLink>
    </div>
  );
}

/** Everything we know about one applicant, minus the actions. */
export function SubmissionDetails({ s }: { s: Submission }) {
  const [showPayment, setShowPayment] = useState(false);
  const r = s.registration_data;
  const hasMeasurements = !!(
    s.height_cm || s.bust_cm || s.waist_cm || s.hips_cm || s.shoe_size || s.hair_color || s.eye_color
  );
  const workLines = (s.previous_work || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const hasExperience = !!(s.experience_level || s.experience_notes);
  const digis = (s.digis || []).length;
  const portfolio = (s.portfolio || []).length;

  return (
    <div className="space-y-5 text-sm">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-1 lg:gap-5">
        <DetailSection title="Contact">
          <DetailRow label="Email" value={s.email} breakAll />
          <DetailRow label="Phone" value={s.phone} />
          <DetailRow label="Born" value={formatDob(s.date_of_birth)} />
          <DetailRow label="Gender" value={s.gender} />
        </DetailSection>

        {hasMeasurements && (
          <DetailSection title="Measurements">
            <DetailRow label="Height" value={cm(s.height_cm)} />
            <DetailRow label="Bust" value={cm(s.bust_cm)} />
            <DetailRow label="Waist" value={cm(s.waist_cm)} />
            <DetailRow label="Hips" value={cm(s.hips_cm)} />
            <DetailRow label="Shoe" value={s.shoe_size} />
            <DetailRow label="Hair" value={s.hair_color} />
            <DetailRow label="Eyes" value={s.eye_color} />
          </DetailSection>
        )}
      </div>

      {hasExperience && (
        <DetailSection title="Experience">
          <DetailRow label="Level" value={experienceLabel(s.experience_level)} />
          {s.experience_notes && (
            <div>
              <dt className="sr-only">Notes</dt>
              <dd className="whitespace-pre-line break-words text-neutral-600">{s.experience_notes}</dd>
            </div>
          )}
        </DetailSection>
      )}

      {(s.self_tape_url || workLines.length > 0) && (
        <DetailSection title="Work">
          {s.self_tape_url && (
            <DetailRow
              label="Self tape"
              value={<OutLink href={s.self_tape_url} title={s.self_tape_url}>Open</OutLink>}
            />
          )}
          {workLines.length > 0 && (
            <div>
              <dt className={s.self_tape_url ? "text-neutral-500" : "sr-only"}>Previous work</dt>
              <dd className="mt-1 space-y-1 text-neutral-800">
                {workLines.map((line, i) => (
                  <p key={i} className="break-words">
                    {linkify(line).map((part, j) =>
                      part.href ? (
                        <span key={j} className="break-all">
                          <OutLink href={part.href} title={part.href}>
                            {shortUrl(part.href)}
                          </OutLink>
                        </span>
                      ) : (
                        <span key={j}>{part.text}</span>
                      )
                    )}
                  </p>
                ))}
              </dd>
            </div>
          )}
        </DetailSection>
      )}

      <DetailSection title="Photos">
        <DetailRow label="Uploaded" value={`${digis} digi${digis === 1 ? "" : "s"} · ${portfolio} portfolio`} />
      </DetailSection>

      {r && (
        <>
          <DetailSection title="Registration details">
            <DetailRow label="Address" value={str(r.address)} />
            <DetailRow label="Weight" value={str(r.weight) ? `${str(r.weight)}kg` : ""} />
            <DetailRow label="Pants" value={str(r.pants_size)} />
            <DetailRow label="Top" value={str(r.top_size)} />
            <DetailRow label="Hair length" value={str(r.hair_length)} />
            <DetailRow label="Inseam" value={str(r.inseam) ? `${str(r.inseam)}cm` : ""} />
            <DetailRow label="Languages" value={str(r.languages)} />
            <DetailRow label="Talents" value={str(r.special_talents)} />
            <DetailRow label="Clients" value={str(r.notable_clients)} />
            <DetailRow label="TikTok" value={str(r.social_tiktok)} breakAll />
            <DetailRow label="Availability" value={str(r.availability)} />
            <DetailRow label="How heard" value={str(r.how_heard)} />
          </DetailSection>

          <DetailSection title="Emergency contact">
            <DetailRow label="Name" value={str(r.emergency_contact_name)} />
            <DetailRow label="Relation" value={str(r.emergency_contact_relationship)} />
            <DetailRow label="Phone" value={str(r.emergency_contact_phone)} />
          </DetailSection>

          {(str(r.abn) || str(r.tfn) || str(r.bank_name) || str(r.bank_bsb) || str(r.bank_account)) && (
            <section>
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium text-nice-black">Payment</h3>
                <button
                  type="button"
                  onClick={() => setShowPayment((v) => !v)}
                  aria-pressed={showPayment}
                  className="text-xs text-neutral-500 underline-offset-2 hover:text-nice-black hover:underline"
                >
                  {showPayment ? "Hide" : "Show"}
                </button>
              </div>
              <dl className="space-y-1.5">
                <DetailRow label="ABN" value={str(r.abn)} />
                <DetailRow label="TFN" value={str(r.tfn) && <Masked value={str(r.tfn)} shown={showPayment} />} />
                <DetailRow label="Bank" value={str(r.bank_name)} />
                <DetailRow label="BSB" value={str(r.bank_bsb) && <Masked value={str(r.bank_bsb)} shown={showPayment} />} />
                <DetailRow
                  label="Account"
                  value={str(r.bank_account) && <Masked value={str(r.bank_account)} shown={showPayment} />}
                />
              </dl>
            </section>
          )}

          <DetailSection title="Agreements">
            <DetailRow label="Code of conduct" value={r.code_of_conduct_agreed ? "Agreed" : "Not agreed"} />
            <DetailRow label="Contract" value={r.agreement_signed ? "Signed" : "Not signed"} />
            <DetailRow label="Signature" value={str(r.agreement_signature)} />
            <DetailRow label="Signed" value={str(r.agreement_signed_at) ? formatDay(str(r.agreement_signed_at)) : ""} />
          </DetailSection>
        </>
      )}
    </div>
  );
}
