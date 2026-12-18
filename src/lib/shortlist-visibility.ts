/**
 * Who a client share link (/s/<token>) shows: shortlisted people, and booked
 * people with a "Booked" tag, so someone a client picked doesn't vanish once
 * the agency books them. Anyone moved back to New or rejected drops off.
 *
 * The admin side counts client picks with this. Keep it in step with
 * src/app/api/shortlist/[token]/route.ts and select/route.ts, which decide
 * what the client actually sees and can pick.
 */
export const CLIENT_LINK_STATUSES: readonly string[] = ["shortlisted", "booked"];

/** True if someone with this status is on the client links right now. */
export function onClientLink(status: string) {
  return CLIENT_LINK_STATUSES.includes(status);
}
