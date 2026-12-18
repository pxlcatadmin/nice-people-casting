import type { MetadataRoute } from "next";

/**
 * Admin pages, client shortlists, private castings and registration links are
 * kept out of search with a noindex tag on the page (see the layout.tsx files).
 * They aren't blocked here on purpose: a crawler has to load a page to see its
 * noindex, and link preview bots (X, Slack) skip anything robots.txt blocks.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/"] },
  };
}
