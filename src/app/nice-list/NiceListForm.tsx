"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/form/Field";
import { FormHeader } from "@/components/form/FormHeader";
import { Spinner } from "@/components/ui/Spinner";
import { StatePage } from "@/components/ui/StatePage";

const SITE_URL = "https://nicepeople.au";
const INSTAGRAM_URL = "https://www.instagram.com/nicepeopleau/";

type FieldErrors = { name?: string; email?: string; phone?: string };

export default function NiceListForm() {
  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  // A problem that isn't one field's fault: the save failed, no connection.
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // Bumped whenever there's something to point at, so focus moves after the
  // messages are on the page.
  const [focusTick, setFocusTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const update = (field: keyof typeof form, value: string) => {
    setFormError("");
    if (field !== "company") {
      setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    }
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // Go to the first field with a message, or to the form's own message.
  useEffect(() => {
    if (!focusTick) return;
    const root = formRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>('input[aria-invalid="true"]');
    const el = target ?? document.getElementById("form-error");
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "center" });
    }
  }, [focusTick]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError("");

    const found: FieldErrors = {};
    if (!form.name.trim()) found.name = "Please add your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      found.email = "Please enter a valid email address.";
    }
    if (form.phone.replace(/\D/g, "").length < 8) {
      found.phone = "Please enter your phone number.";
    }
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
          {"Melbourne, March 2027. Put your name down for a spot and we'll reach out personally in the new year with details."}
        </p>
        <p className="hint mt-2">{"Paid event, limited numbers. No payment needed now."}</p>

        <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
          <Input
            label="Name"
            name="name"
            value={form.name}
            onChange={(v) => update("name", v)}
            autoComplete="name"
            required
            error={errors.name}
          />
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
            label="Phone"
            name="phone"
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(v) => update("phone", v)}
            autoComplete="tel"
            required
            error={errors.phone}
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

          <button
            type="submit"
            aria-busy={submitting || undefined}
            className="btn btn-primary btn-lg w-full"
          >
            {submitting && <Spinner />}
            {submitting ? "Adding your name" : "Put my name down"}
          </button>
          <p className="hint">
            {"You'll also get our newsletter: castings, events and workshops. Unsubscribe any time."}
          </p>
        </form>
      </main>
    </div>
  );
}
