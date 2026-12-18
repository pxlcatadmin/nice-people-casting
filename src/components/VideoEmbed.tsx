"use client";

interface VideoEmbedProps {
  url: string;
  className?: string;
  /** Max height as a Tailwind utility (e.g. "max-h-[70vh]"). Default scales to viewport. */
  maxHeightClass?: string;
  /**
   * Size classes for the player box of YouTube / Vimeo / Drive links, e.g.
   * "aspect-video w-full". When given, they replace the default 9:16 frame
   * (and maxHeightClass / className don't apply to that box), so the page
   * decides the shape and size. Pair it with videoShape() for a good default.
   */
  frameClassName?: string;
}

export type VideoShape = "portrait" | "landscape";

/**
 * Best guess at a link's shape before it loads. YouTube Shorts are tall;
 * ordinary YouTube and Vimeo links are usually wide; Drive can't be told.
 * Returns null when there's no way to know (or the link is a file the
 * browser sizes itself).
 */
export function videoShape(url: string): VideoShape | null {
  const { type } = parseVideoUrl(url || "");
  if (type === "youtube") return /youtube\.com\/shorts\//.test(url) ? "portrait" : "landscape";
  if (type === "vimeo") return "landscape";
  return null;
}

/** What kind of player a link gets: an embedded player, a plain video file, or none. */
export function videoKind(url: string): "embed" | "file" | "unknown" {
  const { type } = parseVideoUrl(url || "");
  if (type === "direct") return "file";
  if (type === "unknown") return "unknown";
  return "embed";
}

function parseVideoUrl(url: string) {
  const trimmed = url.trim();

  // YouTube — covers watch?v=, youtu.be, embed/, shorts/, and live/
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (ytMatch) {
    return {
      type: "youtube" as const,
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`,
    };
  }

  // Vimeo
  const vimeoMatch = trimmed.match(
    /vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d+)/
  );
  if (vimeoMatch) {
    return {
      type: "vimeo" as const,
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
    };
  }

  // Google Drive
  const driveMatch =
    trimmed.match(/drive\.google\.com\/file\/d\/([^/]+)/) ||
    trimmed.match(/drive\.google\.com\/(?:open|uc)\?id=([^&]+)/);
  if (driveMatch) {
    return {
      type: "drive" as const,
      embedUrl: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
    };
  }

  // Direct video files
  if (/\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(trimmed)) {
    return { type: "direct" as const, embedUrl: trimmed };
  }

  return { type: "unknown" as const, embedUrl: trimmed };
}

export default function VideoEmbed({
  url,
  className = "",
  maxHeightClass = "max-h-[75vh]",
  frameClassName,
}: VideoEmbedProps) {
  if (!url || !url.trim()) return null;

  const { type, embedUrl } = parseVideoUrl(url);

  if (type === "unknown") {
    return (
      <a
        href={embedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm text-black hover:underline break-all"
      >
        {embedUrl} →
      </a>
    );
  }

  // Direct video file — browser sizes to natural aspect ratio (portrait, landscape, square).
  if (type === "direct") {
    return (
      <div className={`flex items-center justify-center bg-black rounded-lg overflow-hidden ${className}`}>
        <video
          src={embedUrl}
          controls
          playsInline
          className={`${maxHeightClass} max-w-full w-auto h-auto`}
        />
      </div>
    );
  }

  const iframe = (
    <iframe
      src={embedUrl}
      title="Self tape"
      className="absolute inset-0 w-full h-full"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowFullScreen
    />
  );

  // The page sizes the box itself (see frameClassName).
  if (frameClassName) {
    return <div className={`relative bg-black rounded-lg overflow-hidden ${frameClassName}`}>{iframe}</div>;
  }

  // YouTube / Vimeo / Drive iframes — can't detect natural aspect of remote video.
  // Self-tapes are mostly portrait phone clips, so default to a 9:16 frame
  // capped at the viewport so it doesn't take over the screen.
  return (
    <div
      className={`relative bg-black rounded-lg overflow-hidden mx-auto aspect-[9/16] ${maxHeightClass} ${className}`}
      style={{ maxWidth: "min(100%, calc(75vh * 9 / 16))" }}
    >
      {iframe}
    </div>
  );
}
