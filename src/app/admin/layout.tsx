import type { Metadata } from "next";
import { NO_INDEX } from "../_meta/site";

// Website and Shoots set their own titles. A casting's page sets its title
// from the casting once it loads (usePageTitle).
export const metadata: Metadata = {
  // The template passes " · Nice People" on to Website and Shoots.
  title: { default: "Castings", template: "%s · Nice People" },
  robots: NO_INDEX,
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
