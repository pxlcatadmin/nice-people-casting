import type { Metadata } from "next";
import { NO_INDEX, OPEN_GRAPH_BASE } from "../_meta/site";
import NiceListForm from "./NiceListForm";

// The tab reads "Model + creator workshop · Nice People" (the root layout adds the name).
const title = "Model + creator workshop";
const description =
  "Put your name down for Nice People's first model + creator workshop, in Melbourne in March 2027.";

export const metadata: Metadata = {
  title,
  description,
  // Shared by direct link only, so keep it out of search results.
  robots: NO_INDEX,
  openGraph: { ...OPEN_GRAPH_BASE, title, description },
};

export default function NiceListPage() {
  return <NiceListForm />;
}
