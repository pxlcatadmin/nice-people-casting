"use client";

import Image from "next/image";
import { useState } from "react";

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

const inputClass =
  "w-full px-4 py-3 rounded-lg border border-nice-border text-sm focus:outline-none focus:border-gray-400";
const labelClass = "block text-sm font-medium mb-2 text-gray-700";

function chipClass(selected: boolean) {
  return `px-4 py-2 rounded-full border text-sm transition-colors ${
    selected
      ? "bg-nice-black text-white border-nice-black"
      : "border-nice-border text-gray-600 hover:border-gray-400"
  }`;
}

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
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Any edit clears the last error, so a fixed mistake doesn't keep nagging.
  const update = (field: keyof typeof form, value: string) => {
    setError("");
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const toggleTalentType = (value: string) => {
    setError("");
    setTalentTypes((prev) =>
      prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");

    if (!form.first_name.trim()) return setError("Please add your first name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return setError("Please enter a valid email address.");
    }
    if (!form.city.trim()) return setError("Please tell us your city or suburb.");
    if (talentTypes.length === 0) {
      return setError("Please pick at least one that describes you.");
    }
    if (!isAdult) return setError("This one is for people 18 and over.");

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
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      setSubmitted(true);
      window.scrollTo({ top: 0 });
    } catch {
      setError("Something went wrong. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-white">
        <Image
          src="/nice-people-logo.png"
          alt="Nice People"
          width={135}
          height={60}
          className="mb-6"
          unoptimized
        />
        <h1 className="text-2xl font-semibold text-center mb-3">
          {"Your name's down."}
        </h1>
        <p className="text-gray-500 text-sm text-center max-w-sm">
          {"We'll reach out personally in the new year with more details and next steps."}
        </p>
        <a
          href="https://instagram.com/nicepeopleau"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-8 text-xs text-black hover:underline"
        >
          Follow @nicepeopleau →
        </a>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-nice-border">
        <div className="max-w-lg mx-auto px-6 py-4 flex items-center justify-between">
          <a href="https://nicepeople.au" className="flex items-center">
            <Image
              src="/nice-people-logo.png"
              alt="Nice People"
              width={81}
              height={36}
              unoptimized
            />
          </a>
          <a
            href="https://instagram.com/nicepeopleau"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-gray-500 hover:text-black transition-colors"
          >
            @nicepeopleau
          </a>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-6 pt-8 pb-16">
        <h1 className="text-2xl font-semibold">Model + creator workshop</h1>
        <p className="text-gray-500 text-sm mt-3">
          {"Our first workshop for developing models, creators and actors, in Melbourne in March 2027. Put your name down for a spot and we'll reach out personally in the new year with more details and next steps."}
        </p>
        <p className="text-gray-400 text-xs mt-2">
          {"It's a paid event with limited numbers. No payment needed to put your name down."}
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="nl-first-name" className={labelClass}>
                First name<span className="text-gray-300 ml-1">*</span>
              </label>
              <input
                id="nl-first-name"
                type="text"
                autoComplete="given-name"
                value={form.first_name}
                onChange={(e) => update("first_name", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="nl-last-name" className={labelClass}>
                Last name
              </label>
              <input
                id="nl-last-name"
                type="text"
                autoComplete="family-name"
                value={form.last_name}
                onChange={(e) => update("last_name", e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label htmlFor="nl-email" className={labelClass}>
              Email<span className="text-gray-300 ml-1">*</span>
            </label>
            <input
              id="nl-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="nl-city" className={labelClass}>
              City or suburb<span className="text-gray-300 ml-1">*</span>
            </label>
            <input
              id="nl-city"
              type="text"
              autoComplete="address-level2"
              placeholder="e.g. Brunswick"
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              className={inputClass}
            />
          </div>

          <div role="group" aria-labelledby="nl-types-label">
            <p id="nl-types-label" className={labelClass}>
              {"I'm a"}<span className="text-gray-300 ml-1">*</span>
              <span className="text-gray-400 font-normal ml-2">Pick any that fit</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {TALENT_TYPES.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={talentTypes.includes(value)}
                  onClick={() => toggleTalentType(value)}
                  className={chipClass(talentTypes.includes(value))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="nl-instagram" className={labelClass}>
                Instagram
              </label>
              <input
                id="nl-instagram"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="@handle"
                value={form.instagram}
                onChange={(e) => update("instagram", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="nl-tiktok" className={labelClass}>
                TikTok
              </label>
              <input
                id="nl-tiktok"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="@handle"
                value={form.tiktok}
                onChange={(e) => update("tiktok", e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div role="group" aria-labelledby="nl-represented-label">
            <p id="nl-represented-label" className={labelClass}>
              Are you with an agency?
            </p>
            <div className="flex flex-wrap gap-2">
              {REPRESENTED.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={form.represented === value}
                  onClick={() =>
                    update("represented", form.represented === value ? "" : value)
                  }
                  className={chipClass(form.represented === value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div role="group" aria-labelledby="nl-days-label">
            <p id="nl-days-label" className={labelClass}>
              Which suits you better?
            </p>
            <div className="flex flex-wrap gap-2">
              {PREFERRED_DAYS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={form.preferred_days === value}
                  onClick={() =>
                    update("preferred_days", form.preferred_days === value ? "" : value)
                  }
                  className={chipClass(form.preferred_days === value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => {
                setError("");
                setIsAdult(e.target.checked);
              }}
              className="mt-0.5 w-5 h-5 rounded border-nice-border text-nice-black focus:ring-0 accent-nice-black"
            />
            <span className="text-sm text-gray-700">
              {"I'm 18 or over"}
              <span className="text-gray-300 ml-1">*</span>
            </span>
          </label>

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

          {error && (
            <p role="alert" className="text-sm text-nice-red">
              {error}
            </p>
          )}

          <div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-full bg-nice-black text-white text-sm font-medium disabled:opacity-50 hover:bg-black transition-colors"
            >
              {submitting ? "Adding you..." : "Put my name down"}
            </button>
            <p className="text-gray-400 text-xs mt-3">
              {"We'll only use this to contact you about the workshop. We may share totals with brand partners, never your details."}
            </p>
          </div>
        </form>
      </main>
    </div>
  );
}
