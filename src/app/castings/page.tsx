import BoardVisitMarker from "@/components/BoardVisitMarker";
import { BoardExitMark } from "@/components/form/BoardExitMark";
import {
  CastingCards,
  CastingsPage,
  InstagramLink,
  sortByShootDate,
  type ListedCasting,
} from "@/components/client/CastingList";
import { supabaseAdmin } from "@/lib/supabase-server";

export const revalidate = 60;

async function getActiveCastings(): Promise<ListedCasting[]> {
  const { data, error } = await supabaseAdmin
    .from("jobs")
    .select("id, title, slug, description, shoot_date")
    .eq("status", "open")
    .eq("type", "casting")
    .eq("visibility", "public")
    .order("created_at", { ascending: false });

  // A failed lookup isn't "nothing open": show the error page (with Try again)
  // rather than telling talent there are no castings.
  if (error) throw new Error(`Couldn't load castings: ${error.message}`);
  return sortByShootDate(data ?? []);
}

export default async function PublicCastingsPage() {
  const castings = await getActiveCastings();
  const count = castings.length;

  return (
    <>
      <BoardVisitMarker path="/castings" />
      <BoardExitMark path="/castings" />
      <CastingsPage
        heading="Active castings"
        summary={
          count === 0
            ? "Nothing open right now. Check back soon."
            : `${count} casting${count === 1 ? "" : "s"} open`
        }
        headerAside={<InstagramLink />}
        footerAside={<InstagramLink />}
      >
        {count === 0 ? (
          <div className="rounded-xl border border-nice-border px-6 py-8 text-center">
            <p className="text-sm text-neutral-600">We post new castings on Instagram first.</p>
            <a
              href="https://instagram.com/nicepeopleau"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-nice-black underline-offset-2 hover:underline"
            >
              Follow @nicepeopleau
            </a>
          </div>
        ) : (
          <CastingCards castings={castings} />
        )}
      </CastingsPage>
    </>
  );
}
