"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { ChevronLeftIcon } from "@/components/client/icons";

/**
 * The admin's top-level sections.
 *
 * Deliberately flat and short. Anything that gets added here should be a place
 * someone goes to do a job, not a category of data.
 */
export const ADMIN_SECTIONS = [
  { href: "/admin", label: "Castings", blurb: "Callouts and who applied" },
  { href: "/admin/website", label: "Website", blurb: "Who is on nicepeople.au, and their details" },
  { href: "/admin/shoots", label: "Shoots", blurb: "Jobs, tests, agreements and deal memos", soon: true },
] as const;

/**
 * Would leaving this page lose something? Pages with unsaved work say so with a
 * beforeunload listener, which a move inside the app never triggers, so ask
 * those same listeners the way the browser would. It's only a question: the
 * event is made up (isTrusted is false), so a listener should just call
 * preventDefault() when there's unsaved work, and save or delete nothing.
 */
function pageWantsToWarn() {
  return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
}

/**
 * The page before this one in this tab's history, stepping over entries for the page
 * you're on (its views and dialogs), and how far back it is. Null if the browser
 * can't tell (no Navigation API).
 */
function previousPage(): { url: URL; delta: number } | null {
  type Nav = { currentEntry?: { index: number } | null; entries?: () => { url: string | null }[] };
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const index = nav?.currentEntry?.index ?? -1;
  if (index < 0 || !nav?.entries) return null;
  const entries = nav.entries();
  let back = index - 1;
  while (back >= 0 && entries[back]?.url && new URL(entries[back].url!).pathname === window.location.pathname) back -= 1;
  const url = back >= 0 ? entries[back]?.url : null;
  return url ? { url: new URL(url), delta: back - index } : null;
}

/**
 * A link between admin pages. It opens the page inside the app (quicker, and
 * prefetched), but if the page you're on has unsaved work it loads the new page
 * the ordinary way, so the browser still asks "Leave site?" first.
 * Castings (the tab, the logo) goes back in history when the castings list is the page
 * you came from, like the casting page's breadcrumb: the list comes back as you left it,
 * and Back from there doesn't land on this page again.
 * A link to the page you're already on (its tab, or the logo on Castings) scrolls it back
 * to the top, where its own buttons and filters are.
 */
export function AdminLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string }) {
  const pathname = usePathname();
  return (
    <Link
      href={href}
      onNavigate={(e) => {
        if (href === pathname) {
          e.preventDefault();
          const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
          return;
        }
        if (pageWantsToWarn()) {
          e.preventDefault();
          window.location.assign(href);
          return;
        }
        if (href !== "/admin") return;
        try {
          const prev = previousPage();
          if (prev && prev.url.origin === window.location.origin && prev.url.pathname === "/admin") {
            e.preventDefault();
            window.history.go(prev.delta);
          }
        } catch {
          /* open it the ordinary way */
        }
      }}
      {...props}
    />
  );
}

export function AdminNav({ current }: { current: string }) {
  const pathname = usePathname();
  // With a tab's back arrow showing, "soon" needs a little more room to fit.
  const backArrow = ADMIN_SECTIONS.some((s) => s.href === current && pathname !== s.href);
  return (
    <nav aria-label="Admin sections" className="flex items-center gap-0.5 min-[380px]:gap-1 text-[13px]">
      {ADMIN_SECTIONS.map((s) => {
        const active = s.href === current;
        // On a page inside the section (a casting), its tab is the way back to it: on
        // phones it gets a back arrow. Not under 340px wide, where it wouldn't fit.
        const inside = active && pathname !== s.href;
        return (
          <AdminLink
            key={s.href}
            href={s.href}
            aria-current={active ? "page" : undefined}
            // The ::before strip makes the tap target 44px tall on phones (32px on
            // desktop) without making the tab itself look any bigger. Under 380px wide
            // (small phones) the tabs are a little tighter and "soon" is left off (under
            // 390px with the back arrow), so they fit next to the logo.
            className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-2 min-[380px]:px-2.5 py-1 leading-5 rounded-md transition-colors before:absolute before:inset-x-0 before:-inset-y-2 sm:before:-inset-y-0.5 ${
              active
                ? "bg-neutral-100 text-neutral-900 font-medium"
                : "text-neutral-500 hover:text-neutral-800 hover:bg-neutral-50"
            }`}
          >
            {inside && <ChevronLeftIcon className="-ml-1 -mr-0.5 hidden size-3.5 shrink-0 min-[340px]:block sm:hidden" />}
            {s.label}
            {"soon" in s && s.soon && (
              <span className={`hidden ${backArrow ? "min-[390px]:inline" : "min-[380px]:inline"} text-[10px] font-medium uppercase tracking-wide text-neutral-400`}>
                soon
              </span>
            )}
          </AdminLink>
        );
      })}
    </nav>
  );
}
