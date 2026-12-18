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

export function AdminNav({ current }: { current: string }) {
  return (
    <nav aria-label="Admin sections" className="flex items-center gap-0.5 min-[380px]:gap-1 text-[13px]">
      {ADMIN_SECTIONS.map((s) => {
        const active = s.href === current;
        return (
          <a
            key={s.href}
            href={s.href}
            aria-current={active ? "page" : undefined}
            // The ::before strip makes the tap target 40px tall on phones (32px on
            // desktop) without making the tab itself look any bigger. Under 380px wide
            // (small phones) the tabs are a little tighter so they fit next to the logo.
            className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-2 min-[380px]:px-2.5 py-1 leading-5 rounded-md transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 sm:before:-inset-y-0.5 ${
              active
                ? "bg-neutral-100 text-neutral-900 font-medium"
                : "text-neutral-400 hover:text-neutral-800 hover:bg-neutral-50"
            }`}
          >
            {s.label}
            {"soon" in s && s.soon && (
              <span className="hidden min-[380px]:inline text-[10px] font-medium uppercase tracking-wide text-neutral-400">
                soon
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
}
