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
  title: {
    default: "Nice People Casting",
    template: "%s · Nice People",
  },
  description: "Talent & casting agency",
  metadataBase: new URL("https://casting.nicepeople.au"),
  openGraph: {
    title: "Nice People",
    description: "Talent & casting agency",
    siteName: "Nice People Casting",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Nice People",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Nice People",
    description: "Talent & casting agency",
    images: ["/og-image.png"],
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
