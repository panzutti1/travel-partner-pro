import { describe, expect, it } from "vitest";
import { dmy, nightsWord, staySummary, WEEK_DAYS_FULL } from "@/features/new-booking/ext-hotel-head";

describe("outside hotel stay summary", () => {
  it("reads the form", () => {
    const s = staySummary({ checkIn: "2026-11-29", checkOut: "2026-12-01", meal: "BB", currency: "EGP" }, 2, 0);
    expect(s).toEqual({ nights: 2, period: "29/11/2026 – 01/12/2026", meal: "إفطار", currency: "EGP", regular: 2, weekend: 0 });
  });
  it("splits weekend nights and never goes negative", () => {
    const s = staySummary({ checkIn: "2026-12-03", checkOut: "2026-12-08", meal: "AI", currency: "USD" }, 5, 2);
    expect([s.regular, s.weekend, s.meal]).toEqual([3, 2, "شامل كليًا"]);
    expect(staySummary({ checkIn: "x", checkOut: "", meal: "", currency: "EGP" }, 0, 3)).toMatchObject({ nights: 0, period: "", regular: 0, weekend: 0 });
  });
  it("formats", () => {
    expect(dmy("2026-01-05")).toBe("05/01/2026");
    expect(dmy("")).toBe("");
    expect([1, 2, 3, 11].map(nightsWord)).toEqual(["ليلة", "ليلتين", "3 ليالي", "11 ليلة"]);
    expect(WEEK_DAYS_FULL.map(([d]) => d)).toEqual([6, 7, 1, 2, 3, 4, 5]);
  });
});
