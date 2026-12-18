import type { Metadata } from "next";
import { NotFoundState } from "@/components/ui/NotFoundState";

// Tab reads "Page not found · Nice People" (the root layout's title template).
export const metadata: Metadata = { title: "Page not found" };

/** Any URL that doesn't match a page, and anything that calls notFound(). */
export default function NotFound() {
  return <NotFoundState />;
}
