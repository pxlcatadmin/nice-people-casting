/*
 * What the casting form leaves in this browser for the Google sign-in round trip
 * (/auth/callback reads it), and how it's cleaned up.
 *
 * Key names are the ones live browsers already have, so a sign-in that started
 * before an update still finishes:
 *   np_auth_action    "autofill" (fill the form from a saved profile) or "save_profile"
 *   np_auth_return    the casting's slug, to go back to
 *   np_profile_data   the answers to save as a profile (save_profile only)
 *   np_submission_id  the application to link to that profile (save_profile only)
 * Added: np_auth_return_title (the casting's name, for "Back to ..." links).
 *
 * An application's details shouldn't sit on a shared or borrowed phone after
 * someone gives up on Google, so the profile data carries a time and is
 * dropped once it's older than 15 minutes.
 */

const KEYS = ["np_auth_action", "np_auth_return", "np_auth_return_title", "np_profile_data", "np_submission_id"];
const PROFILE_DATA_MAX_AGE_MS = 15 * 60 * 1000;

export function clearAuthHandoff() {
  try {
    for (const key of KEYS) localStorage.removeItem(key);
  } catch {
    // Private browsing can throw; there's nothing to clean up then.
  }
}

/** The saved profile data, or null if there's none or it's gone stale. */
export function readProfileHandoff(): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem("np_profile_data");
    if (!raw) return null;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const savedAt = typeof data.savedAt === "string" ? new Date(data.savedAt).getTime() : NaN;
    if (Number.isFinite(savedAt) && Date.now() - savedAt > PROFILE_DATA_MAX_AGE_MS) return null;
    return data;
  } catch {
    return null;
  }
}

/** On any form page load: forget a "save my profile" that was never finished. */
export function dropStaleProfileHandoff() {
  try {
    if (!localStorage.getItem("np_profile_data")) return;
    if (readProfileHandoff()) return;
    clearAuthHandoff();
  } catch {
    // ignore
  }
}

export function startHandoff({
  action,
  slug,
  title,
  profileData,
  submissionId,
}: {
  action: "autofill" | "save_profile";
  slug: string;
  title?: string;
  profileData?: Record<string, unknown>;
  submissionId?: string | null;
}) {
  clearAuthHandoff();
  localStorage.setItem("np_auth_action", action);
  localStorage.setItem("np_auth_return", slug);
  if (title) localStorage.setItem("np_auth_return_title", title);
  if (profileData) {
    localStorage.setItem("np_profile_data", JSON.stringify({ ...profileData, savedAt: new Date().toISOString() }));
  }
  if (submissionId) localStorage.setItem("np_submission_id", submissionId);
}
