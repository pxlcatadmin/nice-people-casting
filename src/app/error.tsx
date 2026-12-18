"use client";

import { useEffect, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { StatePage } from "@/components/ui/StatePage";

/**
 * Shown instead of a page when something on it crashes, so nobody is left
 * on a bare "Application error" screen with no way back.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const home = pathname?.startsWith("/admin") ? "/admin" : "/castings";

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatePage
      logoHref={home}
      title="Something went wrong"
      message="Please try again. If it keeps happening, let us know."
      primary={{
        label: "Try again",
        // Refetch the page's data as well as re-rendering it.
        onClick: () =>
          startTransition(() => {
            router.refresh();
            reset();
          }),
      }}
      secondary={{ label: "Go home", href: home }}
    />
  );
}
