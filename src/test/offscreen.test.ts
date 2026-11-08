// Sheets rendered only for PDF/image export must sit in <OffscreenStage>, never at left:-10000px:
// in Arabic (RTL) pages anything past the left edge is scrollable, so the page (or a dialog)
// gained ~10 000 px of empty space to scroll sideways into («إنشاء عروض», «كشف الوصول»).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("off-screen export sheets", () => {
  it("nothing is parked thousands of pixels off the page", () => {
    const bad = files("src")
      .filter((f) => !f.includes("/test/"))
      .filter((f) =>
        /left:\s*-\d{4,}|-left-\[\d{4,}px\]|left-\[-\d{4,}px\]/.test(readFileSync(f, "utf8")),
      );
    expect(bad).toEqual([]);
  });
});
