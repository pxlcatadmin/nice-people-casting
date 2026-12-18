import type { Metadata } from "next";
import { JobNotFound } from "@/components/job/JobNotFound";

// Tab reads "Casting not found · Nice People" (the admin layout's title template).
export const metadata: Metadata = { title: "Casting not found" };

/** /admin/<id> for a casting that doesn't exist: a 404, inside the admin header. */
export default function CastingNotFound() {
  return <JobNotFound />;
}
