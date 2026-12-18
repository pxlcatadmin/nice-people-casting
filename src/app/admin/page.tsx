import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CastingsPage } from "@/components/list/CastingsPage";
import { safeAdminPath } from "@/components/list/safeAdminPath";

/*
 * /admin: the castings list, or the sign-in when there's no admin cookie.
 * The cookie is checked here on the server, so the right screen shows on first paint.
 * ?next=/admin/... (sent by pages that need a sign-in) is where to go afterwards.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [cookieStore, params] = await Promise.all([cookies(), searchParams]);
  const expected = process.env.ADMIN_PASSWORD;
  const signedIn = !!expected && cookieStore.get("admin_auth")?.value === expected;
  const next = safeAdminPath(params.next);

  if (signedIn && next) redirect(next);

  return <CastingsPage signedIn={signedIn} next={next} />;
}
