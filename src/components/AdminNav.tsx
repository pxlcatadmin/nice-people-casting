/**
 * The admin's top-level sections.
 *
 * Deliberately flat and short. Anything that gets added here should be a place
 * someone goes to do a job, not a category of data.
 */
export const ADMIN_SECTIONS = [
  { href: "/admin", label: "Castings", blurb: "Callouts and who applied" },
  { href: "/admin/website", label: "Website", blurb: "Who is on nicepeople.au, and their details" },
  { href: "/admin/shoots", label: "Shoots", blurb: "Jobs, tests, agreements and deal memos" },
] as const;

export function AdminNav({ current }: { current: string }) {
  return (
    <nav className="flex items-center gap-1 text-[13px]">
      {ADMIN_SECTIONS.map((s) => {
        const active = s.href === current;
        return (
          <a
            key={s.href}
            href={s.href}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              active
                ? "bg-neutral-100 text-neutral-900 font-medium"
                : "text-neutral-400 hover:text-neutral-800 hover:bg-neutral-50"
            }`}
          >
            {s.label}
          </a>
        );
      })}
    </nav>
  );
}
