import Image from "next/image";
import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

export type StateAction = {
  label: string;
  /** Internal path, full URL or mailto:. */
  href?: string;
  onClick?: () => void;
};

/**
 * A whole page that says where you are when there's nothing else to show:
 * not found, applications closed, link expired, something went wrong.
 * Same layout everywhere: logo, one heading, one line, up to two actions.
 *
 *   <StatePage title="Page not found" message="..." logoHref="/castings"
 *     primary={{ label: "See open castings", href: "/castings" }} />
 */
export function StatePage({
  title,
  message,
  logoHref = "/castings",
  onLogoClick,
  primary,
  secondary,
  children,
}: {
  title: ReactNode;
  message?: ReactNode;
  /** Where the logo goes. null leaves it unlinked (e.g. a client's shortlist). */
  logoHref?: string | null;
  /** Runs before the logo's link is followed; it can call preventDefault and go there
   *  its own way (the application form steps back to the board it came from). */
  onLogoClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  primary?: StateAction;
  secondary?: StateAction;
  /** Anything extra under the actions, e.g. a small Instagram link. */
  children?: ReactNode;
}) {
  const logo = (
    <Image src="/nice-people-logo.png" alt="Nice People" width={108} height={48} unoptimized priority />
  );

  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 py-16 text-center"
    >
      {logoHref ? (
        <Link href={logoHref} aria-label="Nice People home" className="rounded-md" onClick={onLogoClick}>
          {logo}
        </Link>
      ) : (
        logo
      )}
      <h1 className="mt-10 text-xl font-semibold text-nice-black">{title}</h1>
      {message && <p className="mt-2 max-w-sm text-sm text-neutral-500">{message}</p>}
      {(primary || secondary) && (
        <div className="mt-8 flex w-full max-w-xs flex-col items-stretch gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:justify-center">
          {primary && <ActionButton action={primary} className="btn btn-lg btn-primary" />}
          {secondary && <ActionButton action={secondary} className="btn btn-lg btn-secondary" />}
        </div>
      )}
      {children && <div className="mt-6 text-[13px] text-neutral-500">{children}</div>}
    </main>
  );
}

function ActionButton({ action, className }: { action: StateAction; className: string }) {
  if (action.href) {
    const external = /^(https?:|mailto:|tel:)/.test(action.href);
    return external ? (
      <a href={action.href} className={className} onClick={action.onClick}>
        {action.label}
      </a>
    ) : (
      <Link href={action.href} className={className} onClick={action.onClick}>
        {action.label}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={action.onClick}>
      {action.label}
    </button>
  );
}
