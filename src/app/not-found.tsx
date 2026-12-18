import { StatePage } from "@/components/ui/StatePage";

/** Any URL that doesn't match a page, and anything that calls notFound(). */
export default function NotFound() {
  return (
    <StatePage
      logoHref="/castings"
      title="Page not found"
      message="This link doesn't go anywhere. It may have been mistyped or taken down."
      primary={{ label: "See open castings", href: "/castings" }}
    />
  );
}
