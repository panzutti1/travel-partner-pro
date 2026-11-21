import { describe, expect, it } from "vitest";
import { collectionRate, periodRange, tenure } from "@/features/staff/report";

describe("staff report helpers", () => {
  const now = new Date("2026-11-21T10:00:00Z");
  it("period presets send Cairo days, «من الأول» sends nothing", () => {
    expect(periodRange("all", now)).toEqual([null, null]);
    expect(periodRange("month", now)).toEqual(["2026-11-01", "2026-11-21"]);
    expect(periodRange("last", now)).toEqual(["2026-10-01", "2026-10-31"]);
    expect(periodRange("year", now)).toEqual(["2026-01-01", "2026-11-21"]);
  });
  it("collection rate = paid ÷ due", () => {
    expect(collectionRate({ paid: 2129851, due: 6481630.03 })).toBe(33);
    expect(collectionRate({ paid: 0, due: 0 })).toBeNull();
  });
  it("tenure", () => {
    expect(tenure("2026-10-17", now)).toBe("شهر");
  });
});
