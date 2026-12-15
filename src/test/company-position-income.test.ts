import { describe, expect, it } from "vitest";
import { incomeStatement, type Account } from "@/features/ledger/model";
import {
  alerts,
  change,
  comparableRange,
  indicators,
  insights,
  presetOf,
  presetRange,
  previousRange,
  recommendations,
  slices,
  summary,
  toneOf,
  totalsOf,
  trend,
} from "@/features/company-position/income";

const acc = (id: string, code: string, name: string, type: Account["type"]) =>
  ({ id, code, name, type }) as unknown as Account;
const accounts = [
  acc("r1", "4100", "إيرادات الفنادق", "revenue"),
  acc("r2", "4200", "إيرادات النقل", "revenue"),
  acc("c1", "5100", "تكلفة الفنادق", "cost"),
  acc("e1", "6100", "مرتبات وعمولات", "expense"),
  acc("e2", "6300", "تسويق وإعلانات", "expense"),
];
// revenue is credit (negative in the books), cost / expense debit
const monthly = [
  { account_id: "r1", month: "2026-11-01", amount: -100000 },
  { account_id: "r1", month: "2026-12-01", amount: -200000 },
  { account_id: "r2", month: "2026-12-01", amount: -20000 },
  { account_id: "c1", month: "2026-12-01", amount: 150000 },
  { account_id: "e1", month: "2026-12-01", amount: 30000 },
  { account_id: "e2", month: "2026-12-01", amount: 10000 },
];
const pl = incomeStatement(accounts, monthly, "2026-11-01", "2026-12-31");

describe("income dashboard model", () => {
  it("takes the totals from incomeStatement as they are", () => {
    const t = totalsOf(pl);
    expect(t).toEqual({
      revenue: 320000,
      cost: 150000,
      expenses: 40000,
      gross: 170000,
      net: 130000,
    });
  });

  it("periods: presets, custom, comparable", () => {
    expect(presetRange("month", "2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-15" });
    expect(presetRange("quarter", "2026-12-15")).toEqual({ from: "2026-10-01", to: "2026-12-15" });
    expect(presetRange("year", "2026-12-15")).toEqual({ from: "2026-01-01", to: "2026-12-15" });
    expect(presetRange("last12", "2026-12-15")).toEqual({ from: "2026-01-01", to: "2026-12-15" });
    expect(presetOf("2026-12-01", "2026-12-15", "2026-12-15")).toBe("month");
    expect(presetOf("2026-12-02", "2026-12-15", "2026-12-15")).toBeNull();
    expect(comparableRange("month", "2026-12-01", "2026-12-15")).toEqual({
      from: "2026-11-01",
      to: "2026-11-15",
    });
    expect(comparableRange("month", "2026-03-01", "2026-03-31")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(comparableRange("year", "2026-01-01", "2026-12-15").from).toBe("2025-01-01");
    expect(previousRange("2026-12-11", "2026-12-20")).toEqual({
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(comparableRange(null, "2026-12-11", "2026-12-20")).toEqual(
      previousRange("2026-12-11", "2026-12-20"),
    );
  });

  it("change is unavailable without a previous figure; expenses up is bad", () => {
    expect(change(null, 5)).toBeNull();
    expect(change(0, 5)).toBeNull();
    expect(change(100, 120)).toBe(20);
    expect(change(-100, -50)).toBe(50);
    expect(toneOf("expenses", 10)).toBe("bad");
    expect(toneOf("revenue", 10)).toBe("good");
    expect(toneOf("net", -3)).toBe("bad");
    expect(toneOf("net", null)).toBe("none");
  });

  it("slices: biggest first with percentages", () => {
    const rev = pl.sections.find((s) => s.key === "revenue")!.lines;
    const s = slices(rev);
    expect(s.map((x) => x.pct)).toEqual([93.8, 6.3]);
    expect(s[0]!.label).toBe("إيرادات الفنادق");
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: `x${i}`,
      code: `${i}`,
      name: `n${i}`,
      amount: 10 + i,
      months: [],
    }));
    const m = slices(many);
    expect(m).toHaveLength(5);
    expect(m[4]!.key).toBe("other");
    expect(m[4]!.ids).toHaveLength(3);
  });

  it("trend monthly and cumulative", () => {
    expect(trend(pl, false).map((p) => p.net)).toEqual([100000, 30000]);
    expect(trend(pl, true).map((p) => p.revenue)).toEqual([100000, 320000]);
  });

  it("indicators: ratios now, growth only with a previous period", () => {
    const now = totalsOf(pl);
    const ind = indicators(now, null);
    expect(ind.find((x) => x.key === "gross_margin")!.now).toBe(53.1);
    expect(ind.find((x) => x.key === "net_margin")!.now).toBe(40.6);
    expect(ind.find((x) => x.key === "expense_ratio")!.now).toBe(12.5);
    expect(ind.find((x) => x.key === "revenue_growth")!.now).toBeNull();
    const prev = { ...now, revenue: 160000, expenses: 20000, net: 65000 };
    expect(indicators(now, prev).find((x) => x.key === "revenue_growth")!.now).toBe(100);
  });

  it("words, alerts and suggestions come only from the figures", () => {
    const now = totalsOf(pl);
    const money = (v: number) => `EGP ${v}`;
    expect(summary(now, null, money)).toContain("مفيش قيود في الفترة السابقة");
    expect(summary(now, null, money)).toContain("EGP 130000");
    const rev = slices(pl.sections[0]!.lines);
    const exp = slices(pl.sections[2]!.lines);
    // healthy period, no previous: only the concentration note
    expect(alerts(now, null, rev, exp).map((a) => a.level)).toEqual(["info", "info"]);
    const loss = { ...now, net: -5000 };
    expect(alerts(loss, null, rev, exp)[0]!.level).toBe("critical");
    const prev = { ...now, revenue: 300000, expenses: 20000 };
    const a = alerts(now, prev, rev, exp);
    expect(a.find((x) => x.title === "ارتفاع المصروفات التشغيلية")!.level).toBe("critical");
    expect(insights(now, prev, rev, exp)).toHaveLength(3);
    expect(recommendations(now, prev, rev, exp).length).toBeGreaterThan(0);
    expect(summary({ revenue: 0, cost: 0, expenses: 0, gross: 0, net: 0 }, null, money)).toBe(
      "مفيش قيود إيرادات أو مصروفات في الفترة دي.",
    );
  });
});

describe("report-only rounding residues", () => {
  it("a party made only of figures under 1 EGP shows as zero; real amounts stay", async () => {
    const { dropResidue } = await import("@/features/company-position/model");
    const yasin = {
      id: "x",
      name: "MOHAMMAD YASIN",
      debt: 0,
      credit: 0.01,
      free: 0.01,
      net: -0.01,
    };
    expect(dropResidue(yasin)).toEqual({ ...yasin, credit: 0, free: 0, net: 0 });
    const real = { id: "y", name: "B", debt: 250, credit: 0.4, net: 249.6 };
    expect(dropResidue(real)).toBe(real);
  });
});
