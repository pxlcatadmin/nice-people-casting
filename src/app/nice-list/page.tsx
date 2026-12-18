import type { Metadata } from "next";
import NiceListForm from "./NiceListForm";

const description =
  "Put your name down for the Nice People day in Melbourne, for models and on-camera creators.";

export const metadata: Metadata = {
  title: "The Nice List · Nice People",
  description,
  // Shared by direct link only, so keep it out of search results.
  robots: { index: false, follow: false },
  openGraph: {
    title: "The Nice List",
    description,
    siteName: "Nice People",
    type: "website",
  },
};

export default function NiceListPage() {
  return <NiceListForm />;
}
