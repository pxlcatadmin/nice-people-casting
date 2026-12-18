import Image from "next/image";
import Link from "next/link";

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-white px-6">
      <main id="main" className="flex flex-1 flex-col items-center justify-center py-12">
        <h1 className="sr-only">Nice People</h1>
        <Image
          src="/nice-people-logo.png"
          alt="Nice People"
          width={162}
          height={72}
          className="mb-6"
          priority
          unoptimized
        />
        <p className="mb-10 max-w-xs text-center text-sm text-neutral-500">Talent &amp; casting agency</p>

        <Link href="/castings" className="btn btn-primary btn-lg w-full max-w-xs">
          View active castings
        </Link>
      </main>

      {/* The team's way in. Still here, just not competing with the castings button. */}
      <footer className="flex justify-center pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center px-3 text-[13px] text-neutral-500 underline-offset-2 hover:text-nice-black hover:underline"
        >
          Admin
        </Link>
      </footer>
    </div>
  );
}
