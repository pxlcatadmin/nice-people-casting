"use client";

import { useEffect } from "react";

/**
 * Sets the browser tab title from a client page, e.g. usePageTitle(job?.title)
 * shows "Summer Swim · Nice People". Pass nothing (or null while loading) to keep
 * the default. The old title comes back when the page unmounts.
 *
 * Next streams the layout's metadata <title> in after the page has mounted, which
 * would overwrite a title set once, so this re-applies it whenever the head changes.
 * A <title> element in a client page doesn't work here for the same reason.
 *
 * What comes back afterwards is the title Next set last, so moving to another admin
 * page inside the app (the tabs) shows that page's title, not this one's old default.
 *
 * Server pages and layouts use `export const metadata = { title: "Castings" }` instead.
 */
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const full = `${title} · Nice People`;
    let underneath = document.title;
    const apply = () => {
      if (document.title === full) return;
      underneath = document.title;
      document.title = full;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      // Next may already have put up the next page's title: leave that one.
      if (document.title === full) document.title = underneath;
    };
  }, [title]);
}
