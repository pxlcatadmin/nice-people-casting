import type { DeadReason } from "@/components/client/ShortlistStates";

/*
 * Tab titles for a client shortlist. The server (layout.tsx) and the page
 * (page.tsx, once the shortlist has loaded) both use these, so the tab keeps
 * the same words when the page loads. The root layout adds " · Nice People".
 */

/** "Summer Swim · Shortlist", or just "Shortlist" if the casting has no title. */
export function shortlistTitle(jobTitle: string | null | undefined) {
  const title = jobTitle?.trim();
  return title ? `${title} · Shortlist` : "Shortlist";
}

/** A link that no longer works, in the words of the page's heading. */
export const DEAD_LINK_TITLE: Record<DeadReason, string> = {
  expired: "Link expired",
  revoked: "Link switched off",
  not_found: "Link not found",
};
