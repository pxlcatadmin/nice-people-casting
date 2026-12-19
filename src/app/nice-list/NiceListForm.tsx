"use client";

import { useEffect, useRef, useState } from "react";
import { Checkbox, ChoiceGroup, Input } from "@/components/form/Field";
import { FormHeader } from "@/components/form/FormHeader";
import { Spinner } from "@/components/ui/Spinner";
import { StatePage } from "@/components/ui/StatePage";

const SITE_URL = "https://nicepeople.au";
const INSTAGRAM_URL = "https://www.instagram.com/nicepeopleau/";

const TALENT_TYPES = [
  { value: "model", label: "Model" },
  { value: "creator", label: "Creator" },
  { value: "actor", label: "Actor" },
  { value: "other", label: "Something else" },
];

const REPRESENTED = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const PREFERRED_DAYS = [
  { value: "weekday", label: "Weekday" },
  { value: "weekend", label: "Weekend" },
  { value: "either", label: "Either" },
];

// Same label and required mark as the fields in components/form/Field.tsx.
const LABEL = "block text-sm font-medium mb-2 text-neutral-700";

function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-1 text-neutral-500">
      *
    </span>
  );
}

type FieldErrors = {
  first_name?: string;
  email?: string;
  city?: string;
  talent_types?: string;
  is_adult?: string;
};

export default function NiceListForm() {
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    city: "",
    instagram: "",
    tiktok: "",
    represented: "",
    preferred_days: "",
    company: "", // honeypot, see below
  });
  const [talentTypes, setTalentTypes] = useState<string[]>([]);
  const [isAdult, setIsAdult] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  // A problem that isn't one field's fault: the save failed, no connection.
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // Bumped whenever there's something to point at, so focus moves after the
  // messages are on the page.
  const [focusTick, setFocusTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  // Editing a field clears its own message, so a fixed mistake doesn't keep nagging.
  const clearError = (key: keyof FieldErrors) => {
    setFormError("");
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const update = (field: keyof typeof form, value: string) => {
    if (field === "first_name" || field === "email" || field === "city") clearError(field);
    else setFormError("");
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const toggleTalentType = (value: string) => {
    clearError("talent_types");
    setTalentTypes((prev) =>
      prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value]
    );
  };

  // Go to the first field with a message, or to the form's own message.
  useEffect(() => {
    if (!focusTick) return;
    const root = formRef.current;
    if (!root) return;
    const target = Array.from(
      root.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
    ).find((el) => el.matches("input, textarea, select, button"));
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
      return;
    }
    const message = document.getElementById("form-error");
    if (message) {
      message.focus({ preventScroll: true });
      message.scrollIntoView({ block: "center" });
    }
  }, [focusTick]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    const found: FieldErrors = {};
    if (!form.first_name.trim()) found.first_name = "Please add your first name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      found.email = "Please enter a valid email address.";
    }
    if (!form.city.trim()) found.city = "Please tell us your city or suburb.";
    if (talentTypes.length === 0) {
      found.talent_types = "Please pick at least one that describes you.";
    }
    if (!isAdult) found.is_adult = "This one is for people 18 and over.";

    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFocusTick((t) => t + 1);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/nice-list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          talent_types: talentTypes,
          is_adult: isAdult,
          // Where they came from, e.g. /nice-list?src=email
          source: new URLSearchParams(window.location.search).get("src") || "",
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setFormError(data?.error || "Something went wrong. Please try again.");
        setFocusTick((t) => t + 1);
        return;
      }
      setSubmitted(true);
      window.scrollTo({ top: 0 });
    } catch {
      setFormError("Something went wrong. Please check your connection and try again.");
      setFocusTick((t) => t + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <StatePage
        title="Your name's down"
        message="We've emailed you a copy. We'll reach out personally in the new year with more details and next steps."
        logoHref={SITE_URL}
        secondary={{ label: "Follow @nicepeopleau", href: INSTAGRAM_URL }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <FormHeader step={0} total={0} logoHref={SITE_URL} logoLabel="Nice People website" />

      <main id="main" className="max-w-lg mx-auto px-6 py-8">
        <h1 className="text-2xl font-semibold text-nice-black">Model + creator workshop</h1>
        <p className="mt-3 text-sm text-neutral-600">
          {"Our first workshop for developing models, creators and actors, in Melbourne in March 2027. Put your name down for a spot and we'll reach out personally in the new year with more details and next steps."}
        </p>
        <p className="hint mt-2">
          {"It's a paid event with limited numbers. No payment needed to put your name down."}
        </p>

        <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="First name"
              name="first_name"
              value={form.first_name}
              onChange={(v) => update("first_name", v)}
              autoComplete="given-name"
              required
              error={errors.first_name}
            />
            <Input
              label="Last name"
              name="last_name"
              value={form.last_name}
              onChange={(v) => update("last_name", v)}
              autoComplete="family-name"
            />
          </div>

          <Input
            label="Email"
            name="email"
            type="email"
            inputMode="email"
            value={form.email}
            onChange={(v) => update("email", v)}
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            error={errors.email}
          />

          <Input
            label="City or suburb"
            name="city"
            value={form.city}
            onChange={(v) => update("city", v)}
            autoComplete="address-level2"
            placeholder="e.g. Brunswick"
            required
            error={errors.city}
          />

          {/* Any number of these can be picked, so it's a group of toggles
              rather than the one-answer ChoiceGroup. Same look. */}
          <div>
            <p id="nl-types-label" className={LABEL}>
              {"I'm a"}
              <RequiredMark />
              <span className="ml-2 font-normal text-neutral-500">Pick any that fit</span>
            </p>
            <div
              role="group"
              aria-labelledby="nl-types-label"
              aria-describedby={errors.talent_types ? "nl-types-msg" : undefined}
              className="flex flex-wrap gap-2"
            >
              {TALENT_TYPES.map(({ value, label }, i) => {
                const picked = talentTypes.includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={picked}
                    data-invalid={errors.talent_types && i === 0 ? "true" : undefined}
                    onClick={() => toggleTalentType(value)}
                    className={`px-4 py-2.5 rounded-full text-sm border transition-colors ${
                      picked
                        ? "bg-nice-black text-white border-nice-black"
                        : errors.talent_types
                          ? "border-red-300 text-neutral-600 hover:border-neutral-400"
                          : "border-nice-border text-neutral-600 hover:border-neutral-400"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {errors.talent_types && (
              <p id="nl-types-msg" className="error-text mt-1.5">
                {errors.talent_types}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Instagram"
              name="instagram"
              value={form.instagram}
              onChange={(v) => update("instagram", v)}
              prefix="@"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <Input
              label="TikTok"
              name="tiktok"
              value={form.tiktok}
              onChange={(v) => update("tiktok", v)}
              prefix="@"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>

          <ChoiceGroup
            label="Are you with an agency?"
            options={REPRESENTED}
            value={form.represented}
            onChange={(v) => update("represented", v)}
          />

          <ChoiceGroup
            label="Which suits you better?"
            options={PREFERRED_DAYS}
            value={form.preferred_days}
            onChange={(v) => update("preferred_days", v)}
          />

          <Checkbox
            label={
              <>
                {"I'm 18 or over"}
                <RequiredMark />
              </>
            }
            name="is_adult"
            checked={isAdult}
            onChange={(checked) => {
              clearError("is_adult");
              setIsAdult(checked);
            }}
            error={errors.is_adult}
          />

          {/* Honeypot: hidden from people and screen readers, so only bots fill it. */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="nl-company">Company</label>
            <input
              id="nl-company"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={form.company}
              onChange={(e) => update("company", e.target.value)}
            />
          </div>

          {formError && (
            <div
              id="form-error"
              role="alert"
              tabIndex={-1}
              className="p-3 bg-red-50 text-red-600 text-sm rounded-lg"
            >
              {formError}
            </div>
          )}

          <div>
            <button
              type="submit"
              aria-busy={submitting || undefined}
              className="btn btn-primary btn-lg w-full"
            >
              {submitting && <Spinner />}
              {submitting ? "Adding your name" : "Put my name down"}
            </button>
            <p className="hint mt-3">
              {"We'll only use this to contact you about the workshop. We may share totals with brand partners, never your details."}
            </p>
          </div>
        </form>
      </main>
    </div>
  );
}
