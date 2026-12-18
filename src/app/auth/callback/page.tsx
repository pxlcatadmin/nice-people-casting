"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";
import { StatePage, type StateAction } from "@/components/ui/StatePage";
import { Spinner } from "@/components/ui/Spinner";
import {
  clearAuthHandoff,
  readProfileHandoff,
  signOutHere,
  startHandoff,
  withTimeout,
} from "@/components/form/authHandoff";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

type View = {
  title: string;
  message?: string;
  primary?: StateAction;
  secondary?: StateAction;
};

/** What the casting form left in this browser before it sent the person to Google. */
type Handoff = {
  action: string | null;
  slug: string | null;
  title: string | null;
  profileData: Record<string, unknown> | null;
  submissionId: string | null;
};

function readHandoff(): Handoff {
  try {
    return {
      action: localStorage.getItem("np_auth_action"),
      slug: localStorage.getItem("np_auth_return"),
      title: localStorage.getItem("np_auth_return_title"),
      profileData: readProfileHandoff(),
      submissionId: localStorage.getItem("np_submission_id"),
    };
  } catch {
    return { action: null, slug: null, title: null, profileData: null, submissionId: null };
  }
}

export default function AuthCallback() {
  const [busy, setBusy] = useState<string | null>("Signing you in");
  const [view, setView] = useState<View | null>(null);
  // Read once: later attempts (Try again) reuse it after the device copy is cleared.
  const handoffRef = useRef<Handoff | null>(null);
  const welcomeSentRef = useRef(false);

  const run = useCallback(async () => {
    setView(null);
    setBusy("Signing you in");
    if (!handoffRef.current) handoffRef.current = readHandoff();
    const handoff = handoffRef.current;
    const backHref = handoff.slug ? `/${handoff.slug}` : null;
    const backLabel = "Back to the casting";
    const castings: StateAction = { label: "See open castings", href: "/castings" };
    const back: StateAction = backHref ? { label: backLabel, href: backHref } : castings;

    // Start Google again with the same details, e.g. after it was cancelled.
    const retrySignIn: StateAction = {
      label: "Try again",
      onClick: () => {
        if (handoff.slug && (handoff.action === "autofill" || handoff.action === "save_profile")) {
          startHandoff({
            action: handoff.action,
            slug: handoff.slug,
            title: handoff.title ?? undefined,
            profileData: handoff.profileData ?? undefined,
            submissionId: handoff.submissionId,
          });
        }
        supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
      },
    };

    try {
      // Supabase finishes the Google sign-in when the client starts.
      const {
        data: { session },
        error,
      } = await withTimeout(supabase.auth.getSession());

      if (error || !session) {
        clearAuthHandoff();
        setView({
          title: "We couldn't sign you in",
          message:
            handoff.action === "save_profile"
              ? "Google didn't finish signing you in, so your profile isn't saved. Your application was still sent."
              : handoff.action
                ? backHref
                  ? "Google didn't finish signing you in. Try again, or go back to the casting and fill in your details by hand."
                  : "Google didn't finish signing you in. Please try again."
                : // Nothing on this device says where they came from, so there's
                  // no Try again here: point them back to where they can start again.
                  backHref
                  ? "Google didn't finish signing you in. Go back to the casting to try again, or fill in your details by hand."
                  : "Google didn't finish signing you in. To try again, open your casting or registration link and choose \u201cSign in with Google\u201d.",
          primary: handoff.action ? retrySignIn : back,
          secondary: handoff.action ? back : backHref ? castings : undefined,
        });
        return;
      }

      const userId = session.user.id;
      const userEmail = session.user.email || "";

      if (handoff.action === "save_profile") {
        setBusy("Saving your profile");
        const data = handoff.profileData;
        if (!data) {
          clearAuthHandoff();
          await signOutHere(supabase.auth);
          setView({
            title: "We couldn't save your profile",
            message:
              "Your details are only kept on this device for 15 minutes, and that time has passed. Your application was still sent. You can save your profile next time you apply.",
            primary: back,
            secondary: backHref ? castings : undefined,
          });
          return;
        }

        const { error: profileError } = await withTimeout(
          supabase.from("profiles").upsert({
            id: userId,
            email: userEmail,
            first_name: data.first_name || "",
            last_name: data.last_name || "",
            phone: data.phone || "",
            instagram: data.instagram || "",
            date_of_birth: data.date_of_birth || null,
            gender: data.gender || "",
            height_cm: data.height_cm ? parseInt(String(data.height_cm)) : null,
            bust_cm: data.bust_cm ? parseInt(String(data.bust_cm)) : null,
            waist_cm: data.waist_cm ? parseInt(String(data.waist_cm)) : null,
            hips_cm: data.hips_cm ? parseInt(String(data.hips_cm)) : null,
            shoe_size: data.shoe_size || "",
            hair_color: data.hair_color || "",
            eye_color: data.eye_color || "",
            experience_level: data.experience_level || "none",
            experience_notes: data.experience_notes || "",
            saved_digis: Array.isArray(data.digis) ? data.digis : [],
            updated_at: new Date().toISOString(),
          })
        );

        // Welcome email (fire and forget), once per visit.
        if (!welcomeSentRef.current) {
          welcomeSentRef.current = true;
          fetch("/api/welcome-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail, first_name: data.first_name || "" }),
          }).catch(() => {});
        }

        if (profileError) {
          console.error("Profile save error:", profileError);
          // Keep the details in memory so Try again doesn't need Google again.
          clearAuthHandoff();
          setView({
            title: "We couldn't save your profile",
            message: "Your application was still sent. Try saving again, or save your profile next time you apply.",
            primary: { label: "Try again", onClick: () => void run() },
            secondary: {
              ...back,
              onClick: () => void signOutHere(supabase.auth),
            },
          });
          return;
        }

        // Link the application to this profile.
        if (handoff.submissionId) {
          const { error: linkError } = await supabase
            .from("submissions")
            .update({ profile_id: userId })
            .eq("id", handoff.submissionId);
          if (linkError) console.error("Submission link error:", linkError);
        }

        clearAuthHandoff();
        // Nothing else needs the sign-in, so don't leave it on a shared device.
        await signOutHere(supabase.auth);
        setView({
          title: "Your profile is saved",
          message:
            "Next time you apply, choose \u201cSign in with Google\u201d and we'll fill in the form for you.",
          primary: back,
          secondary: backHref ? castings : undefined,
        });
        return;
      }

      if (handoff.action === "autofill") {
        setBusy("Getting your details");
        const { data: profile, error: profileError } = await withTimeout(
          supabase.from("profiles").select("*").eq("id", userId).maybeSingle()
        );
        if (profileError) console.error("Profile load error:", profileError);
        // No saved profile yet: pass the id and email so the form knows they're signed in.
        // A failed lookup is flagged so the form can say so instead of treating them as new.
        const autofill = profile ?? { id: userId, email: userEmail, ...(profileError ? { load_failed: true } : {}) };
        sessionStorage.setItem("np_autofill", JSON.stringify(autofill));
        clearAuthHandoff();
        window.location.replace(backHref ?? "/castings");
        return;
      }

      clearAuthHandoff();
      setView({
        title: "You're signed in",
        message: "Open the casting link again to apply with your saved details.",
        primary: castings,
      });
    } catch (err) {
      console.error("Sign-in callback error:", err);
      setView({
        title: "Something went wrong signing you in",
        message:
          handoff.action === "save_profile"
            ? "We lost the connection while saving your profile. Your application was still sent."
            : "We lost the connection while signing you in. Check your connection and try again.",
        primary: { label: "Try again", onClick: () => void run() },
        secondary: back,
      });
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  if (view) {
    return <StatePage title={view.title} message={view.message} primary={view.primary} secondary={view.secondary} />;
  }

  return (
    <main
      id="main"
      aria-busy="true"
      className="min-h-dvh flex flex-col items-center justify-center px-6 bg-white"
    >
      <Image src="/nice-people-logo.png" alt="Nice People" width={108} height={48} unoptimized priority />
      <p role="status" className="mt-10 flex items-center gap-2 text-sm text-neutral-500">
        <Spinner />
        {busy ?? "Signing you in"}
      </p>
    </main>
  );
}
