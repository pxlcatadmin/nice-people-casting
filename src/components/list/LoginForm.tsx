"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { usePageTitle } from "@/components/ui/usePageTitle";

/**
 * The admin sign-in. A real form, so Enter submits and password managers
 * recognise it. Calls onSignedIn once the cookie is set; the button keeps
 * saying "Signing in…" until the page moves on.
 */
export function LoginForm({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // The tab says what this is while the form shows, then goes back to "Castings".
  usePageTitle("Sign in");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!password) {
      setError("Enter the password.");
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        onSignedIn();
        return;
      }
      setError(res.status === 401 ? "Wrong password." : "Couldn't sign in. Try again in a moment.");
    } catch {
      setError("Couldn't sign in. Check your connection and try again.");
    }
    setPending(false);
    inputRef.current?.select();
  }

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 pb-[10vh]">
      <Image src="/nice-people-logo.png" alt="Nice People" width={108} height={48} className="mb-8" unoptimized priority />
      <form onSubmit={submit} noValidate className="w-full max-w-sm">
        <h1 className="sr-only">Sign in to the castings admin</h1>
        {/* Lets password managers pair the saved password with this site's admin. */}
        <input type="text" name="username" autoComplete="username" defaultValue="admin" hidden readOnly />
        <label htmlFor="admin-password" className="sr-only">
          Admin password
        </label>
        <input
          ref={inputRef}
          id="admin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error) setError("");
          }}
          placeholder="Admin password"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "admin-password-error" : undefined}
          className="field h-12"
        />
        {error && (
          <p id="admin-password-error" role="alert" className="error-text mt-2 text-[13px]">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className="btn btn-primary btn-lg mt-4 w-full">
          {pending && <Spinner />}
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
