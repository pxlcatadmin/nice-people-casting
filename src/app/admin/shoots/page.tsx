import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminHeader } from "@/components/ui/AdminHeader";

/**
 * Shoots: jobs, creative tests, agreements and deal memos.
 *
 * Placeholder while the section is built, so the menu never leads somewhere
 * broken. What goes here is deliberately one mechanism with three templates:
 * a paid job, a creative test, and a client deal memo, all signed through the
 * flow that already works for the talent agreement.
 */
export default async function ShootsPage() {
  // Same gate as the rest of the admin: no password cookie, no page.
  const expected = process.env.ADMIN_PASSWORD;
  const cookieStore = await cookies();
  if (!expected || cookieStore.get("admin_auth")?.value !== expected) {
    redirect("/admin?next=/admin/shoots");
  }

  return (
    <div className="min-h-screen bg-white text-nice-black">
      <AdminHeader current="/admin/shoots" />
      <main id="main" className="mx-auto max-w-5xl px-5 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold">Shoots</h1>
        <div className="card mt-6 flex flex-col items-center px-6 py-12 text-center">
          <span className="badge badge-neutral">Being built</span>
          <p className="mt-3 max-w-md text-sm text-neutral-600 text-balance">
            Jobs, creative tests, and the agreements that go with them. We&rsquo;re building this next.
          </p>
          <p className="mt-1.5 max-w-md text-[13px] text-neutral-500 text-balance">
            Until then, talent agreements are signed through a registration callout in Castings.
          </p>
          <Link href="/admin" className="btn btn-secondary btn-sm mt-5">
            Go to Castings
          </Link>
        </div>
      </main>
    </div>
  );
}
