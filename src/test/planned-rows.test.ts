import { describe, expect, it } from "vitest";
import { extrasOf, plannedLeft, withPlannedExtra } from "@/features/new-booking/planned-rows";
import type { Installment } from "@/features/new-booking/payment";

describe("planned extra comes back as typed (owner 2026-12-18)", () => {
  it("one date: 10,000 left saved + 2,000 extra → the form shows 12,000 on that date", () => {
    const saved: Installment[] = [{ key: 1, date: "2026-12-25", amount: "10000", way: "transfer" }];
    const rows = withPlannedExtra(saved, [{ reservation_id: "r1", amount: 2000, way: "transfer" }]);
    expect(rows).toEqual([{ key: 1, date: "2026-12-25", amount: "12000", way: "transfer" }]);
    expect(saved[0]!.amount).toBe("10000");
  });
  it("a schedule: the extra goes on the last row of its way", () => {
    const saved: Installment[] = [
      { key: 1, date: "2026-12-20", amount: "4000", way: "transfer" },
      { key: 2, date: "2026-12-24", amount: "3000", way: "cash" },
      { key: 3, date: "2026-12-28", amount: "3000", way: "transfer" },
    ];
    const rows = withPlannedExtra(saved, [{ reservation_id: "r1", amount: 500, way: "transfer" }]);
    expect(rows.map((r) => r.amount)).toEqual(["4000", "3000", "3500"]);
  });
  it("«عند المورد»: the extra is added on that service's line too, so the row still adds up", () => {
    const saved: Installment[] = [
      {
        key: 1,
        date: "2027-01-16",
        amount: "3900",
        way: "hotel",
        targets: [{ key: "r2", amount: "3900", supplierId: "s1" }],
      },
    ];
    const rows = withPlannedExtra(saved, [{ reservation_id: "r2", amount: 2520, way: "hotel" }]);
    expect(rows[0]!.amount).toBe("6420");
    expect(rows[0]!.targets).toEqual([{ key: "r2", amount: "6420", supplierId: "s1" }]);
  });
  it("a way with no row gets its own row; nothing planned changes nothing", () => {
    const saved: Installment[] = [{ key: 1, date: "2026-12-25", amount: "1000", way: "transfer" }];
    const rows = withPlannedExtra(saved, [{ reservation_id: "r1", amount: 200, way: "cash" }]);
    expect(rows[1]).toEqual({ key: 2, date: "2026-12-25", amount: "200", way: "cash" });
    expect(withPlannedExtra(saved, [])).toEqual(saved);
  });
  it("the summary: المتبقي = what is left + the extra; the debt is part of what is left", () => {
    expect(plannedLeft(10000, 2000, 0)).toEqual({ left: 12000, extra: 2000, debt: 0, covered: 0 });
    expect(plannedLeft(10000, 0, 2000)).toEqual({ left: 10000, extra: 0, debt: 2000, covered: 0 });
  });

  it("nets an extra against the debt with no date (R26-00097)", () => {
    // 13,980 left; 16,500 planned at the hotel on a 10,080 hotel part → 6,420 extra + 3,900 transfer debt
    expect(plannedLeft(13980, 6420, 3900)).toEqual({
      left: 16500,
      extra: 2520,
      debt: 0,
      covered: 3900,
    });
    // extra smaller than the debt: what it doesn't cover stays debt
    expect(plannedLeft(10000, 500, 2000)).toEqual({
      left: 10000,
      extra: 0,
      debt: 1500,
      covered: 500,
    });
    expect(
      extrasOf([
        { reservation_id: "a", plan: { extra_left: 0, extra_way: null } },
        { reservation_id: "b", plan: { extra_left: 2520, extra_way: "hotel" } },
      ]),
    ).toEqual([{ reservation_id: "b", amount: 2520, way: "hotel" }]);
  });
});
