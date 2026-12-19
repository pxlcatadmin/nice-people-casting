import type { Metadata } from "next";
import NiceListForm from "./NiceListForm";

const description =
  "Put your name down for Nice People's first model + creator workshop, in Melbourne in March 2027.";

export const metadata: Metadata = {
  title: "Model + creator workshop · Nice People",
  description,
  // Shared by direct link only, so keep it out of search results.
  robots: { index: false, follow: false },
  openGraph: {
    title: "Model + creator workshop",
    description,
    siteName: "Nice People",
    type: "website",
  },
};

export default function NiceListPage() {
  return <NiceListForm />;
}
