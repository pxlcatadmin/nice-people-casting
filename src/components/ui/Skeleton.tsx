import type { ComponentPropsWithoutRef } from "react";

/**
 * A grey placeholder block shaped like the content that is loading.
 * Size it with classes: <Skeleton className="h-4 w-40" />, <Skeleton className="aspect-[3/4] rounded-xl" />.
 */
export function Skeleton({ className = "", ...rest }: ComponentPropsWithoutRef<"div">) {
  return <div aria-hidden="true" className={`skeleton ${className}`} {...rest} />;
}
