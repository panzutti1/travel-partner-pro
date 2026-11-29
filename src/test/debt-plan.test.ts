import { describe, expect, it } from "vitest";
import { addMonths, splitPlan } from "@/features/receivables/DebtPlan";

describe("customer debt instalments (owner 2026-11-29)", () => {
  it("splits the whole debt evenly, the last part takes the rounding", () => {
    const p = splitPlan(25000, 3, "2026-12-05", "month");
    expect(p.map((x) => x.date)).toEqual(["2026-12-05", "2027-01-05", "2027-02-05"]);
    expect(p.map((x) => Number(x.amount))).toEqual([8333.33, 8333.33, 8333.34]);
    expect(p.reduce((s, x) => s + Number(x.amount), 0)).toBeCloseTo(25000, 2);
  });
  it("keeps the day or takes the month's last day", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(splitPlan(1000, 2, "2026-12-01", "2weeks").map((x) => x.date)).toEqual(["2026-12-01", "2026-12-15"]);
  });
});
