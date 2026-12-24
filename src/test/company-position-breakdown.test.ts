import { describe, expect, it } from "vitest";
import type { PositionNow, PositionPoint } from "@/features/company-position/api";
import {
  groups,
  inRange,
  insights,
  items,
  mismatch,
  monthChange,
  pctOf,
  tableRows,
  totalOf,
  waterfall,
} from "@/features/company-position/breakdown";

// the live figures of 2026-12-15 (the three cards: 18,683,120.59 / 1,679,119.00 / 17,004,001.59)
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

describe("financial center breakdown", () => {
  it("both doughnuts reconcile with the cards", () => {
    const a = groups(now, "asset");
    const l = groups(now, "liability");
    expect(totalOf(a)).toBe(18683120.59);
    expect(totalOf(l)).toBe(1679119);
    expect(a.map((g) => [g.key, g.total])).toEqual([
      ["suppliers", 9099526.1],
      ["customers", 8983714.16],
      ["cash", 599880.33],
    ]);
    expect(l.map((g) => [g.key, g.total])).toEqual([
      ["customers", 1606560.01],
      ["suppliers", 63804],
      ["staff", 8754.99],
    ]);
    expect(mismatch(totalOf(a), 18683120.59)).toBeNull();
    expect(mismatch(100, 99.5)).toBe(0.5);
  });

  it("the partner's loan is its own liability group, and lowers the net", () => {
    const withLoan = { ...now, liabilities: { ...now.liabilities, partner_loan: 5300000 } };
    const l = groups(withLoan, "liability");
    expect(l.at(-1)).toMatchObject({ key: "partner", total: 5300000 });
    expect(totalOf(l)).toBe(6979119);
    const w = waterfall(withLoan);
    expect(w.at(-2)).toMatchObject({ key: "liability:partner", amount: -5300000 });
    expect(w.at(-1)!.amount).toBe(11704001.59);
    expect(tableRows(items(withLoan), "الشريك", "liability").map((x) => x.key)).toEqual([
      "partner_loan",
    ]);
    // nothing owed = no empty group
    expect(groups(now, "liability").some((g) => g.key === "partner")).toBe(false);
  });

  it("the design's colours", () => {
    expect(groups(now, "asset").map((g) => g.color)).toEqual(["#8B5CF6", "#3B82F6", "#10B981"]);
    expect(groups(now, "liability").map((g) => g.color)).toEqual(["#EF4444", "#F97316", "#F59E0B"]);
  });

  it("percentages", () => {
    const a = groups(now, "asset");
    expect(a.map((g) => pctOf(g.total, 18683120.59))).toEqual([48.7, 48.1, 3.2]);
    expect(pctOf(5, 0)).toBe(0);
  });

  it("falls back to one supplier line without the split", () => {
    const { suppliers_split: _, ...old } = now;
    const s = groups(old, "asset")[0]!;
    expect(s.items.map((x) => x.key)).toEqual(["suppliers_held"]);
    expect(s.total).toBe(9099526.1);
  });

  it("the waterfall goes up by assets, down by liabilities and ends on the net card", () => {
    const w = waterfall(now);
    expect(w.map((s) => s.key)).toEqual([
      "asset:suppliers",
      "asset:customers",
      "asset:cash",
      "liability:customers",
      "liability:suppliers",
      "liability:staff",
      "net",
    ]);
    expect(w.slice(0, 3).every((s) => s.kind === "up")).toBe(true);
    expect(w.slice(3, 6).every((s) => s.kind === "down")).toBe(true);
    // each step starts where the one before ended
    for (let i = 1; i < 6; i++) {
      const prev = w[i - 1]!.after;
      const s = w[i]!;
      expect(s.kind === "up" ? s.base : s.base + s.value).toBeCloseTo(prev, 2);
    }
    expect(w[2]!.after).toBe(18683120.59);
    const net = w.at(-1)!;
    expect(net.kind).toBe("total");
    expect(net.amount).toBe(17004001.59);
    expect(net.base).toBe(0);
  });

  it("insights come from the figures", () => {
    const t = insights(now);
    expect(t[0]).toContain("48.7%");
    expect(t[0]).toContain("48.1%");
    expect(t[0]).toContain("3.2%");
    expect(t.some((x) => x.includes("أرصدة عملاء لدى الشركة"))).toBe(true);
  });

  it("the table hides zero lines, searches label and code, filters by type", () => {
    const all = items(now);
    expect(tableRows(all, "", "all").map((x) => x.key)).not.toContain("custody_liability");
    expect(tableRows(all, "2300", "all").map((x) => x.key)).toEqual(["salaries"]);
    expect(tableRows(all, "", "liability").every((x) => x.side === "liability")).toBe(true);
    const sumAll = tableRows(all, "", "asset").reduce((s, x) => s + x.value, 0);
    expect(Math.round(sumAll * 100) / 100).toBe(18683120.59);
  });

  it("history ranges keep real days only", () => {
    const series: PositionPoint[] = [
      { day: "2026-11-30", assets: 10, liabilities: 4, net: 6, cash: 1 },
      { day: "2026-12-01", assets: 11, liabilities: 4, net: 7, cash: 1 },
      { day: "2026-12-15", assets: 20, liabilities: 5, net: 15, cash: 1 },
    ];
    expect(inRange(series, "2026-12-15", { kind: "30" }).map((p) => p.day)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-15",
    ]);
    expect(
      inRange(series, "2026-12-15", { kind: "custom", from: "2026-12-01", to: "2026-12-10" }).map(
        (p) => p.day,
      ),
    ).toEqual(["2026-12-01"]);
    expect(monthChange(series, "2026-12-15", "net")).toEqual({
      pct: 150,
      delta: 9,
      since: "2026-11-30",
    });
    expect(monthChange(series.slice(1), "2026-12-15", "net").pct).toBeNull();
  });
});
