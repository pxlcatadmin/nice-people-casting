"use client";

import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";
import { StatePage } from "@/components/ui/StatePage";
import { Spinner } from "@/components/ui/Spinner";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function AuthCallback() {
  const [status, setStatus] = useState<"loading" | "saving" | "done" | "error">("loading");
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("");
  // Where "Back" goes: the casting they came from, if we know it.
  const [backSlug, setBackSlug] = useState<string | null>(null);

  useEffect(() => {
    async function handleCallback() {
      // Supabase handles the OAuth token exchange automatically
      const { data: { session }, error } = await supabase.auth.getSession();

      const slugBeforeSignIn = localStorage.getItem("np_auth_return");
      if (error || !session) {
        localStorage.removeItem("np_auth_action");
        localStorage.removeItem("np_auth_return");
        setBackSlug(slugBeforeSignIn);
        setStatus("error");
        setTitle("We couldn't sign you in");
        setMessage(
          slugBeforeSignIn
            ? "Google didn't finish signing you in. Go back to the casting and try again, or fill in your details by hand."
            : "Google didn't finish signing you in. Please try again."
        );
        return;
      }

      const userId = session.user.id;
      const userEmail = session.user.email || "";

      // Check what action we need to perform
      const action = localStorage.getItem("np_auth_action");
      const returnSlug = localStorage.getItem("np_auth_return");

      if (action === "save_profile") {
        // Save profile from last submission data
        setStatus("saving");
        setMessage("Saving your profile");
        let saved = false;

        const savedData = localStorage.getItem("np_profile_data");
        if (savedData) {
          const data = JSON.parse(savedData);

          // Upsert profile
          const { error: profileError } = await supabase.from("profiles").upsert({
            id: userId,
            email: userEmail,
            first_name: data.first_name || "",
            last_name: data.last_name || "",
            phone: data.phone || "",
            instagram: data.instagram || "",
            date_of_birth: data.date_of_birth || null,
            gender: data.gender || "",
            height_cm: data.height_cm ? parseInt(data.height_cm) : null,
            bust_cm: data.bust_cm ? parseInt(data.bust_cm) : null,
            waist_cm: data.waist_cm ? parseInt(data.waist_cm) : null,
            hips_cm: data.hips_cm ? parseInt(data.hips_cm) : null,
            shoe_size: data.shoe_size || "",
            hair_color: data.hair_color || "",
            eye_color: data.eye_color || "",
            experience_level: data.experience_level || "none",
            experience_notes: data.experience_notes || "",
            saved_digis: data.digis || [],
            updated_at: new Date().toISOString(),
          });

          if (profileError) {
            console.error("Profile save error:", profileError);
          } else {
            saved = true;
          }

          // Send welcome email for new profiles (fire and forget)
          try {
            await fetch("/api/welcome-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: userEmail, first_name: data.first_name || "" }),
            });
          } catch {}

          // Link the submission to this profile if we have a submission ID
          const submissionId = localStorage.getItem("np_submission_id");
          if (submissionId) {
            await supabase
              .from("submissions")
              .update({ profile_id: userId })
              .eq("id", submissionId);
          }
        }

        // Clean up
        localStorage.removeItem("np_auth_action");
        localStorage.removeItem("np_profile_data");
        localStorage.removeItem("np_submission_id");
        localStorage.removeItem("np_auth_return");

        if (saved) {
          setStatus("done");
          setTitle("Your profile is saved");
          setMessage("Next time you apply, choose \u201cFill in my details with Google\u201d and we'll fill in the form for you.");
        } else {
          setStatus("error");
          setTitle("We couldn't save your profile");
          setMessage("Your application was still sent. You can save your profile next time you apply.");
        }

      } else if (action === "autofill") {
        // Fetch profile and store for autofill
        setStatus("saving");
        setMessage("Getting your details");

        const { data: profile } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", userId)
          .single();

        if (profile) {
          sessionStorage.setItem("np_autofill", JSON.stringify(profile));
        } else {
          // First-timer who clicked sign in - pass their ID and email so the form knows they're authenticated
          sessionStorage.setItem("np_autofill", JSON.stringify({ id: userId, email: userEmail }));
        }

        // Clean up and redirect back to the form
        localStorage.removeItem("np_auth_action");
        const slug = returnSlug || "/";
        localStorage.removeItem("np_auth_return");

        window.location.href = `/${slug}`;
        return;

      } else {
        // Unknown action, just redirect home
        localStorage.removeItem("np_auth_action");
        localStorage.removeItem("np_auth_return");
        setStatus("done");
        setTitle("You're signed in");
        setMessage("");
      }
    }

    handleCallback();
  }, []);

  if (status === "done" || status === "error") {
    const back = backSlug ? `/${backSlug}` : null;
    return (
      <StatePage
        title={title}
        message={message || undefined}
        primary={back ? { label: "Back to the casting", href: back } : { label: "See open castings", href: "/castings" }}
        secondary={back ? { label: "See open castings", href: "/castings" } : undefined}
      />
    );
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
        {status === "loading" ? "Signing you in" : message}
      </p>
    </main>
  );
}
