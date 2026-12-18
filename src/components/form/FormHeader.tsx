import Image from "next/image";
import Link from "next/link";
import type { MouseEvent } from "react";

/**
 * The sticky bar on the public application and registration form:
 * the logo on the left (a link back to the castings, or to nicepeople.au on a
 * registration link), one segment per step on the right.
 * While the casting loads, pass total={0} for an empty bar.
 *
 * The segments share the space that's left, up to 32px each, so 7, 8 or 9 steps
 * still fit next to the logo on a 360px phone.
 */
export function FormHeader({
  step,
  total,
  stepName,
  logoHref = "/castings",
  logoLabel = "Nice People: see all castings",
  onLogoClick,
}: {
  step: number;
  total: number;
  /** Read out with the progress, e.g. "Digitals". */
  stepName?: string;
  logoHref?: string;
  /** What the logo link says to screen readers; match it to logoHref. */
  logoLabel?: string;
  onLogoClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <header className="sticky top-0 bg-white/90 backdrop-blur-sm border-b border-nice-border z-10">
      <div className="max-w-lg mx-auto px-6 py-4 flex items-center gap-6">
        <Link
          href={logoHref}
          onClick={onLogoClick}
          aria-label={logoLabel}
          className="shrink-0 rounded-md"
        >
          <Image src="/nice-people-logo.png" alt="" width={81} height={36} unoptimized priority />
        </Link>
        {total > 0 && (
          <div
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={step}
            aria-valuetext={`Step ${step} of ${total}${stepName ? `: ${stepName}` : ""}`}
            className="flex min-w-0 flex-1 justify-end gap-1.5"
          >
            {Array.from({ length: total }, (_, i) => i + 1).map((s) => (
              <div
                key={s}
                className={`h-1 min-w-2 max-w-8 flex-1 rounded-full transition-colors ${
                  s <= step ? "bg-nice-black" : "bg-nice-border"
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
