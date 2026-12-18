"use client";

import VideoEmbed, { videoKind, videoShape, type VideoShape } from "@/components/VideoEmbed";

// Frame sizes. Phones: a fixed box the width of the screen (portrait capped
// at 70% of the screen height). Desktop: the biggest box of that shape that
// fits the media column (cq units are the column's size, see the wrapper).
const FRAME: Record<VideoShape, string> = {
  portrait:
    "aspect-[9/16] w-full max-w-[calc(70dvh*9/16)] mx-auto lg:max-w-none lg:w-[min(100cqw,calc(100cqh*9/16))]",
  landscape: "aspect-video w-full lg:w-[min(100cqw,calc(100cqh*16/9))]",
};

/**
 * The self tape, sized for its shape. Links can't tell us their shape before
 * they load, so we guess (Shorts tall, other YouTube and Vimeo wide, Drive
 * tall) and offer a Portrait / Landscape switch.
 */
export function SelfTape({
  url,
  shape,
  onShapeChange,
}: {
  url: string;
  /** The shape picked with the switch, if any. */
  shape: VideoShape | undefined;
  onShapeChange: (shape: VideoShape) => void;
}) {
  const kind = videoKind(url);
  const current: VideoShape = shape ?? videoShape(url) ?? "portrait";

  if (kind === "unknown") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl bg-nice-gray px-6 py-12 text-center lg:flex-1">
        <p className="text-sm text-neutral-600">This self tape link can&apos;t play here.</p>
        <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
          Open self tape
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 lg:min-h-0 lg:flex-1">
      <div className="flex items-center justify-center lg:min-h-0 lg:flex-1 lg:[container-type:size]">
        {kind === "embed" ? (
          <VideoEmbed url={url} frameClassName={FRAME[current]} />
        ) : (
          <VideoEmbed url={url} className="w-full lg:h-full" maxHeightClass="max-h-[70dvh] lg:max-h-full" />
        )}
      </div>
      {/* Toasts stay above this row on the desktop slideshow (see PhotoStrip). */}
      <div className="flex items-center justify-between gap-3" data-toast-above="">
        {kind === "embed" ? (
          <div className="segmented h-7" role="group" aria-label="Video shape">
            {(["portrait", "landscape"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={current === s}
                onClick={() => onShapeChange(s)}
                className="px-2.5 text-xs"
              >
                {s === "portrait" ? "Portrait" : "Landscape"}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-neutral-500 underline-offset-2 hover:text-nice-black hover:underline"
        >
          Open in new tab
        </a>
      </div>
    </div>
  );
}
