"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import "./globals.css";

/**
 * Last resort: shown when the root layout itself fails, so it can't rely on
 * anything the layout provides. Plain markup and inline styles.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const pathname = usePathname();
  const home = pathname?.startsWith("/admin") ? "/admin" : "/castings";

  const button: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    height: 44,
    padding: "0 24px",
    borderRadius: 9999,
    fontSize: 14,
    fontWeight: 500,
    textDecoration: "none",
    cursor: "pointer",
    fontFamily: "inherit",
  };

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#fff",
          color: "#1a1a1a",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif",
        }}
      >
        <title>Nice People Casting</title>
        <main
          style={{
            minHeight: "100dvh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "64px 24px",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          <a href={home} aria-label="Nice People home">
            {/* eslint-disable-next-line @next/next/no-img-element -- no image pipeline to rely on here */}
            <img src="/nice-people-logo.png" alt="Nice People" width={108} height={48} style={{ display: "block" }} />
          </a>
          <h1 style={{ margin: "40px 0 0", fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
          <p style={{ margin: "8px 0 0", maxWidth: 384, fontSize: 14, lineHeight: 1.5, color: "#737373" }}>
            Please try again. If it keeps happening, let us know.
          </p>
          <div style={{ marginTop: 32, display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{ ...button, border: "none", background: "#1a1a1a", color: "#fff" }}
            >
              Try again
            </button>
            <a href={home} style={{ ...button, border: "1px solid #e5e5e5", background: "#fff", color: "#1a1a1a" }}>
              Go home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
