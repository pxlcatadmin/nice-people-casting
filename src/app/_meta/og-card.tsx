import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The link preview card (WhatsApp, iMessage, Slack, Instagram DMs, X) shared by
 * every opengraph-image route: white, the nice people logo, a near-black title
 * and an optional pill, sized so it still reads as a 300px chat thumbnail.
 */

export const OG_SIZE = { width: 1200, height: 630 };

const INK = "#1a1a1a"; // nice-black
const GREY = "#525252"; // neutral-600
const SOFT = "#f5f5f5"; // neutral-100

// Read from disk once per server instance, so previews never depend on the
// live site (or a preview deployment hotlinking it).
let logo: Promise<string | null> | null = null;
function loadLogo() {
  logo ??= readFile(join(process.cwd(), "public", "nice-people-logo.png"))
    .then((png) => `data:image/png;base64,${png.toString("base64")}`)
    .catch(() => {
      logo = null;
      return null;
    });
  return logo;
}

export interface OgCardProps {
  /** Big line. Clipped to two lines. */
  title?: string;
  /** Smaller grey line under the title. */
  subtitle?: string;
  /** A pill under the text: dark for a call to action, soft for a state. */
  pill?: { label: string; tone: "dark" | "soft" };
}

export async function ogCard({ title, subtitle, pill }: OgCardProps) {
  const src = await loadLogo();

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "56px 100px",
          backgroundColor: "#ffffff",
          color: INK,
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" width={title ? 225 : 315} height={title ? 100 : 140} />
        ) : (
          <div style={{ fontSize: 64, letterSpacing: -2 }}>nice people</div>
        )}
        {title && (
          <div
            style={{
              display: "block",
              marginTop: 40,
              maxWidth: 1000,
              fontSize: 72,
              lineHeight: 1.12,
              letterSpacing: -1.5,
              textAlign: "center",
              // Satori has no bold face without a font file, so a hairline
              // stroke in the same colour gives the title some weight.
              WebkitTextStroke: `1.5px ${INK}`,
              lineClamp: 2,
            }}
          >
            {title}
          </div>
        )}
        {subtitle && (
          <div
            style={{
              display: "flex",
              marginTop: title ? 18 : 28,
              fontSize: 36,
              color: GREY,
              textAlign: "center",
            }}
          >
            {subtitle}
          </div>
        )}
        {pill && (
          <div
            style={{
              display: "flex",
              marginTop: 40,
              padding: "16px 44px",
              borderRadius: 999,
              fontSize: 32,
              backgroundColor: pill.tone === "dark" ? INK : SOFT,
              color: pill.tone === "dark" ? "#ffffff" : GREY,
            }}
          >
            {pill.label}
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE }
  );
}
