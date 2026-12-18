import Image from "next/image";

/**
 * The sticky bar on the public application and registration form:
 * the logo on the left, one segment per step on the right.
 * While the casting loads, pass total={0} for an empty bar.
 */
export function FormHeader({ step, total }: { step: number; total: number }) {
  return (
    <header className="sticky top-0 bg-white/90 backdrop-blur-sm border-b border-nice-border z-10">
      <div className="max-w-lg mx-auto px-6 py-4 flex items-center justify-between">
        <Image src="/nice-people-logo.png" alt="Nice People" width={81} height={36} unoptimized priority />
        <div className="flex gap-1.5">
          {Array.from({ length: total }, (_, i) => i + 1).map((s) => (
            <div
              key={s}
              className={`h-1 w-8 rounded-full transition-colors ${s <= step ? "bg-nice-black" : "bg-nice-border"}`}
            />
          ))}
        </div>
      </div>
    </header>
  );
}
