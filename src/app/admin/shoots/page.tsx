"use client";

import { AdminNav } from "@/components/AdminNav";

/**
 * Shoots: jobs, creative tests, agreements and deal memos.
 *
 * Placeholder while the section is built, so the menu never leads somewhere
 * broken. What goes here is deliberately one mechanism with three templates:
 * a paid job, a creative test, and a client deal memo, all signed through the
 * flow that already works for the talent agreement.
 */
export default function ShootsPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-800">
      <div className="border-b border-neutral-100">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-3">
          <AdminNav current="/admin/shoots" />
        </div>
      </div>
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-16 text-center">
        <h1 className="text-base font-medium mb-2">Shoots</h1>
        <p className="text-[13px] text-neutral-400 max-w-md mx-auto">
          Jobs, creative tests, and the agreements that go with them. Being built next.
        </p>
      </div>
    </div>
  );
}
