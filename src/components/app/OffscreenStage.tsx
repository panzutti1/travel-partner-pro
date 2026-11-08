// Holds sheets that are rendered only to be turned into a PDF / image (html-to-image needs them laid out).
// It sits at the page's corner with no size and clips what it holds, so it never widens the page.
// Don't park such sheets thousands of pixels to the left: in Arabic (RTL) pages anything past the left edge is
// scrollable, and the page gains thousands of pixels of empty space to scroll sideways into.
import type { ReactNode } from "react";

export function OffscreenStage({ width, children }: { width: number; children: ReactNode }) {
  return (
    <div
      aria-hidden
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: 0,
        height: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: -1,
      }}
    >
      <div style={{ width }}>{children}</div>
    </div>
  );
}
