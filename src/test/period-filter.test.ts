import { describe, expect, it } from "vitest";
import { hasPeriod, inPeriod } from "@/features/party-net/period";

describe("«من / إلى» (owner 2026-12-08)", () => {
  it("keeps everything without a period", () => {
    expect(hasPeriod({ from: "", to: "" })).toBe(false);
    expect(inPeriod(null, { from: "", to: "" })).toBe(true);
  });
  it("takes a booking by its first day, both ends included", () => {
    const p = { from: "2026-10-10", to: "2026-12-08" };
    expect(inPeriod("2026-10-10", p)).toBe(true);
    expect(inPeriod("2026-12-08T10:00:00Z", p)).toBe(true);
    expect(inPeriod("2026-10-09", p)).toBe(false);
    expect(inPeriod(null, p)).toBe(false);
    expect(inPeriod("2027-01-01", { from: "2026-10-10", to: "" })).toBe(true);
  });
});
