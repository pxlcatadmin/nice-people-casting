import BoardVisitMarker from "@/components/BoardVisitMarker";
import { BoardExitMark } from "@/components/form/BoardExitMark";
import {
  CastingCards,
  CastingsPage,
  sortByShootDate,
  type ListedCasting,
} from "@/components/client/CastingList";
import { supabaseAdmin } from "@/lib/supabase-server";

export const revalidate = 60;

// Prevent search engines from indexing the private dashboard.
export const metadata = {
  robots: { index: false, follow: false },
};

async function getPrivateCastings(): Promise<ListedCasting[]> {
  const { data, error } = await supabaseAdmin
    .from("jobs")
    .select("id, title, slug, description, shoot_date")
    .eq("status", "open")
    .eq("type", "casting")
    .eq("visibility", "private")
    .order("created_at", { ascending: false });

  // A failed lookup isn't "nothing here": show the error page (with Try again).
  if (error) throw new Error(`Couldn't load private castings: ${error.message}`);
  return sortByShootDate(data ?? []);
}

export default async function PrivateCastingsPage() {
  const castings = await getPrivateCastings();
  const count = castings.length;

  return (
    <>
      <BoardVisitMarker path="/castings/private" />
      <BoardExitMark path="/castings/private" />
      <CastingsPage
        heading="Private castings"
        summary={
          count === 0
            ? "Nothing here right now."
            : `${count} private casting${count === 1 ? "" : "s"}`
        }
        headerAside={<span className="badge badge-neutral">Private</span>}
        footerAside={<p>Private link, please don&apos;t share</p>}
      >
        {count === 0 ? (
          <div className="rounded-xl border border-nice-border px-6 py-8 text-center">
            <p className="text-sm text-neutral-600">No private castings right now.</p>
          </div>
        ) : (
          <CastingCards castings={castings} />
        )}
      </CastingsPage>
    </>
  );
}
