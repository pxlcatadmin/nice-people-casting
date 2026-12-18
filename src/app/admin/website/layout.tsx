import type { Metadata } from "next";

export const metadata: Metadata = { title: "Website" };

export default function WebsiteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
