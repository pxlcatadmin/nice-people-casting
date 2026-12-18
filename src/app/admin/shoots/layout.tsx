import type { Metadata } from "next";

export const metadata: Metadata = { title: "Shoots" };

export default function ShootsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
