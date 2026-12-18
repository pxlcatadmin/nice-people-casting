import { Skeleton } from "@/components/ui/Skeleton";

/** Grey blocks shaped like the view that is loading. */
export function JobViewSkeleton({ view }: { view: "slideshow" | "grid" | "table" }) {
  return (
    <div role="status" aria-label="Loading applicants" className="mx-auto max-w-6xl px-5 sm:px-6 py-4 sm:py-6">
      {view === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i}>
              <Skeleton className="aspect-[3/4] rounded-xl" />
              <Skeleton className="mt-2 h-4 w-3/4" />
              <Skeleton className="mt-1.5 h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : view === "table" ? (
        <div className="space-y-3">
          <Skeleton className="h-4 w-full max-w-md" />
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-4 lg:gap-6 lg:h-[calc(100dvh-var(--chrome)-3rem)]">
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <Skeleton className="aspect-[3/4] max-h-[62dvh] w-full rounded-xl lg:aspect-auto lg:max-h-none lg:flex-1" />
            <div className="flex gap-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-24 w-20 shrink-0" />
              ))}
            </div>
          </div>
          <div className="space-y-3 lg:w-80">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-11 w-full rounded-full" />
            <Skeleton className="h-8 w-full rounded-full" />
            <div className="space-y-2 pt-4">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          </div>
        </div>
      )}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
