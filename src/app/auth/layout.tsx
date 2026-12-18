import type { Metadata } from "next";
import { NO_INDEX } from "../_meta/site";

// /auth/callback: the short stop after Google sign-in.
export const metadata: Metadata = {
  title: "Signing in",
  robots: NO_INDEX,
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
