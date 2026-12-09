import { describe, expect, it } from "vitest";
import { splitDetails } from "@/features/hotel-bookings/model";

describe("splitDetails (R26-00036: margin_floor object crashed the editor)", () => {
  it("edits text values only and keeps objects aside", () => {
    const { text, kept } = splitDetails({
      trip: "رحله الفيوم",
      unit_sell: "600",
      margin_floor: { floor: 30000, profit: 4200 },
    });
    expect(text).toEqual({ trip: "رحله الفيوم", unit_sell: "600" });
    expect(kept).toEqual({ margin_floor: { floor: 30000, profit: 4200 } });
    // every editable value can be trimmed (the crash was `.trim` on the object)
    expect(Object.values(text).every((v) => typeof v.trim() === "string")).toBe(true);
  });
  it("handles empty details", () => {
    expect(splitDetails(null)).toEqual({ text: {}, kept: {} });
  });
});
