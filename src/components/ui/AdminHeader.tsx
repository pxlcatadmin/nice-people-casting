import Image from "next/image";
import type { ReactNode } from "react";
import { AdminLink, AdminNav } from "@/components/AdminNav";

const WIDTHS = {
  "5xl": "max-w-5xl",
  "6xl": "max-w-6xl",
} as const;

/**
 * The one header for every admin page: logo (to /admin), the section tabs,
 * and the page's own actions on the right. Sticky, so the tabs never move.
 *
 *   <AdminHeader current="/admin" actions={<button className="btn btn-primary btn-sm">+ New callout</button>} />
 *   <AdminHeader current="/admin" width="6xl" subheader={<Breadcrumbs />} />
 *
 * Use the same width as the page body under it (5xl for lists, 6xl for photo pages).
 * On phones the logo and tabs keep one row; actions drop to a second row if they don't fit.
 * On the very narrowest screens the tabs scroll sideways rather than widening the page.
 */
export function AdminHeader({
  current,
  width = "5xl",
  actions,
  subheader,
}: {
  /** The AdminNav section this page belongs to: "/admin", "/admin/website" or "/admin/shoots". */
  current: string;
  width?: keyof typeof WIDTHS;
  /** Buttons on the right, e.g. "+ New callout" or "Publish". */
  actions?: ReactNode;
  /** An optional second row: breadcrumbs, a page toolbar. */
  subheader?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-nice-border bg-white/90 backdrop-blur">
      <div className={`mx-auto px-5 sm:px-6 ${WIDTHS[width]}`}>
        <div className="flex min-h-14 flex-wrap items-center gap-x-4 sm:flex-nowrap">
          <div className="flex h-14 min-w-0 items-center gap-2 min-[380px]:gap-3 sm:gap-5">
            <AdminLink href="/admin" className="shrink-0 rounded-md">
              <Image src="/nice-people-logo.png" alt="Nice People" width={72} height={32} unoptimized priority />
            </AdminLink>
            {/* Scrolls sideways only if the tabs can't fit (under ~320px). The padding keeps the
                tabs' tap areas and focus rings inside the scroll box; the negative margin cancels it. */}
            <div className="-mx-1 -my-1.5 min-w-0 overflow-x-auto px-1 py-1.5 hide-scrollbar">
              <AdminNav current={current} />
            </div>
          </div>
          {/* The second-row spacing sits on the buttons themselves, so actions hidden on
              this screen (max-sm:hidden) leave no empty strip under the tabs. */}
          {actions && (
            <div className="ml-auto flex shrink-0 items-center gap-2 *:my-1 sm:*:my-0">{actions}</div>
          )}
        </div>
        {subheader && <div className="pb-3">{subheader}</div>}
      </div>
    </header>
  );
}
