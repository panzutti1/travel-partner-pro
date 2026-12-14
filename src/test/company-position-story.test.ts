import { describe, expect, it } from "vitest";
import type { PositionNow, PositionPoint } from "@/features/company-position/api";
import {
  assetFamilies,
  bridge,
  headline,
  liabilityFamilies,
  monthChange,
  monthPoints,
} from "@/features/company-position/story";

// the live figures of 2026-12-15
const now: PositionNow = {
  day: "2026-12-15",
  assets: {
    cash: 599500.33,
    custody: 380,
    customers: 153813.16,
    suppliers_held: 9099526.1,
    customers_opening: 8829901,
  },
  liabilities: {
    taxes: 2754.99,
    custody: 0,
    salaries: 6000,
    suppliers_owed: 63804,
    customers_credit: 1334210.01,
    customers_prepaid: 272350,
    suppliers_opening: 0,
  },
  future_supplier_cost: 719198.9,
  missing_cost_bookings: 0,
  suppliers_split: { insurance: 8483560, free: 494610, advance: 121356.1 },
};

const total = (fs: { total: number }[]) =>
  Math.round(fs.reduce((s, f) => s + f.total, 0) * 100) / 100;

describe("financial position story", () => {
  it("the breakdowns add up to the cards", () => {
    expect(total(assetFamilies(now))).toBe(18683120.59);
    expect(total(liabilityFamilies(now))).toBe(1679119);
  });

  it("families are biggest first and drop zero lines", () => {
    const a = assetFamilies(now);
    expect(a.map((f) => f.key)).toEqual(["suppliers", "customers", "cash"]);
    expect(liabilityFamilies(now).flatMap((f) => f.items.map((x) => x.key))).not.toContain(
      "custody",
    );
  });

  it("falls back to one supplier line without the split", () => {
    const { suppliers_split: _, ...old } = now;
    const s = assetFamilies(old).find((f) => f.key === "suppliers")!;
    expect(s.items).toHaveLength(1);
    expect(s.total).toBe(9099526.1);
  });

  it("the bridge ends on the net", () => {
    const steps = bridge(assetFamilies(now), liabilityFamilies(now));
    const last = steps.at(-1)!;
    expect(last.kind).toBe("total");
    expect(last.after).toBe(17004001.59);
    expect(last.value).toBe(17004001.59);
    // a liability step hangs from the running figure down
    const down = steps.find((s) => s.kind === "down")!;
    expect(down.base + down.value).toBeCloseTo(18683120.59, 2);
  });

  it("one point per month, the current month until today", () => {
    const series: PositionPoint[] = [
      { day: "2026-11-30", assets: 10, liabilities: 4, net: 6, cash: 1 },
      { day: "2026-12-01", assets: 11, liabilities: 4, net: 7, cash: 1 },
      { day: "2026-12-15", assets: 20, liabilities: 5, net: 15, cash: 1 },
    ];
    const m = monthPoints(series, "2026-12-15");
    expect(m.map((x) => x.day)).toEqual(["2026-11-30", "2026-12-15"]);
    expect(m[0]!.label).toBe("نوفمبر 2026");
    expect(m[1]!.partial).toBe(true);
    expect(monthChange(series, "2026-12-15", "net")).toEqual({
      pct: 150,
      delta: 9,
      since: "2026-11-30",
    });
    expect(monthChange(series.slice(1), "2026-12-15", "net").pct).toBeNull();
  });

  it("the headline names the net, the cash and where most assets sit", () => {
    expect(headline(assetFamilies(now), liabilityFamilies(now))).toBe(
      "صافينا 17.0M جنيه — الكاش اللي في إيدينا 600K — و49% من أصولنا عند الموردين.",
    );
  });
});
