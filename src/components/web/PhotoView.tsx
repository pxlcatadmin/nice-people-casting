"use client";

import { PhotoViewer } from "@/components/client/PhotoViewer";
import { useOverlayHistory } from "@/components/ui/overlayHistory";
import { useEscapeLayer, useOverlay } from "@/components/ui/overlays";

/**
 * A person's photos full size, over the board: the same viewer clients get, with
 * arrows and swipes between photos. Closes with X, Escape, a tap on the dark
 * around the photo, or Back, and leaves the board exactly where it was.
 */
export function PhotoView({
  name,
  photos,
  index,
  onIndex,
  onClose,
}: {
  name: string;
  photos: string[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  useOverlayHistory(true, onClose);
  // first in line for Escape, so the board's own Escape (close everyone) doesn't run too
  useEscapeLayer(true, onClose);
  useOverlay("dialog", true);
  return (
    <span
      className="contents"
      onClick={(e) => {
        // the viewer is a portal, but its clicks still come through here: one on the
        // dark backdrop itself (not the photo or a button) closes it
        if (e.target instanceof Element && e.target.matches('[role="dialog"]')) onClose();
      }}
    >
      <PhotoViewer name={name} photos={photos} index={index} onIndex={onIndex} onClose={onClose} />
    </span>
  );
}
