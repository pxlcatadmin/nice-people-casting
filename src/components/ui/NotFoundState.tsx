"use client";

import { usePathname } from "next/navigation";
import { StatePage } from "./StatePage";

/**
 * The "Page not found" page. Under /admin it points back to the admin;
 * everywhere else it points to the open castings.
 */
export function NotFoundState() {
  const admin = usePathname()?.startsWith("/admin") ?? false;
  return (
    <StatePage
      logoHref={admin ? "/admin" : "/castings"}
      title="Page not found"
      message="This link doesn't go anywhere. It may have been mistyped or taken down."
      primary={admin ? { label: "Back to admin", href: "/admin" } : { label: "See open castings", href: "/castings" }}
    />
  );
}
