"use client";

import { AdminLink } from "@/components/AdminNav";
import { AdminHeader } from "@/components/ui/AdminHeader";
import { usePageTitle } from "@/components/ui/usePageTitle";

/**
 * A casting id that doesn't exist (mistyped, or the casting was deleted).
 * Keeps the admin header and tabs, so getting back is one click.
 */
export function JobNotFound() {
  usePageTitle("Casting not found");
  return (
    <div className="min-h-screen bg-white">
      <AdminHeader current="/admin" width="6xl" />
      <main id="main" tabIndex={-1} className="flex flex-col items-center px-6 py-20 text-center">
        <h1 className="text-xl font-semibold text-nice-black">Casting not found</h1>
        <p className="mt-2 max-w-sm text-sm text-neutral-500">This casting doesn&apos;t exist or was deleted.</p>
        <AdminLink href="/admin" className="btn btn-primary mt-8">
          Back to castings
        </AdminLink>
      </main>
    </div>
  );
}
