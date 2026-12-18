import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { UIProvider } from "@/components/ui/UIProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Pages read "<page> · Nice People"; the home page (and a casting whose
  // details couldn't be loaded) is just the name.
  title: {
    default: "Nice People",
    template: "%s · Nice People",
  },
  description: "Talent & casting agency",
  metadataBase: new URL("https://casting.nicepeople.au"),
  // The preview image comes from the nearest opengraph-image.tsx (this folder,
  // castings/, [slug]/, s/[token]/). Pages that set their own openGraph keep
  // siteName and type by spreading OPEN_GRAPH_BASE from _meta/site.ts.
  openGraph: {
    title: "Nice People",
    description: "Talent & casting agency",
    siteName: "Nice People Casting",
    type: "website",
    locale: "en_AU",
  },
  // X takes its title, description and image from openGraph above (or from the page's own).
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {/* Hidden until a keyboard user tabs to it. Only appears on pages with an element id="main". */}
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <UIProvider>{children}</UIProvider>
      </body>
    </html>
  );
}
