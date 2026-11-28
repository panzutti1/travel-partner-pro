import {
  emptyObjective,
  monthName,
  planMonths,
  planProblems,
  readNum,
  splitGaps,
  spread,
} from "@/features/strategy/plan";
import {
  ALERT_DEFAULTS,
  ALERT_FIELDS,
  alertCount,
  daysBetween,
  demoAlerts,
  readSetting,
} from "@/features/strategy/alerts";
import { describe, expect, it } from "vitest";
import {
  DEMO_GOALS,
  METRICS,
  achievement,
  asOfDate,
  cumulative,
  demoDaily,
  demoOverview,
  fmtMoney,
  periodRange,
  share,
} from "@/features/strategy/model";

describe("executive leadership model", () => {
  it("periods", () => {
    expect(periodRange("month", "2026-11-28")).toMatchObject({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(periodRange("quarter", "2026-11-28")).toMatchObject({
      from: "2026-10-01",
      to: "2026-12-31",
    });
    expect(periodRange("year", "2026-02-10")).toMatchObject({
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(periodRange("month", "2028-02-05").to).toBe("2028-02-29");
    expect(asOfDate(periodRange("month", "2026-11-28"), "2026-11-28")).toBe("2026-11-28");
    expect(asOfDate(periodRange("month", "2026-10-03"), "2026-11-28")).toBe("2026-10-31");
  });

  it("shares never invent a 0% for an empty whole", () => {
    expect(share(5, 48)).toBe(10.4);
    expect(share(5, 0)).toBeNull();
    expect(share(null, 10)).toBeNull();
  });

  it("the specification's demo goals: 91.7% weighted, 100% coverage, new customers above 100%", () => {
    const a = achievement(DEMO_GOALS);
    expect(a.achievement).toBe(91.7);
    expect(a.coverage).toBe(100);
    expect(a.status).toBe("at_risk");
    expect(a.over).toEqual([{ name: "عملاء جدد", pct: 125 }]);
  });

  it("coverage under 70% says «قياس غير كافٍ» whatever the achievement", () => {
    const a = achievement([
      { name: "a", owner: "", weight: 60, target: 100, actual: 100, unit: "money" },
      { name: "b", owner: "", weight: 40, target: null, actual: null, unit: "money" },
    ]);
    expect(a.coverage).toBe(60);
    expect(a.achievement).toBe(100);
    expect(a.status).toBe("insufficient");
  });

  it("demo dataset is consistent (no double counting)", () => {
    const d = demoOverview();
    expect(d.supplier_confirmed_sales + d.sales_pending_supplier).toBe(d.commercial_sales);
    expect(d.commercial_sales / d.bookings_count).toBe(18_000);
    expect(
      d.receivables!.booking_level + d.receivables!.adjustments_open - d.receivables!.free_credit,
    ).toBe(d.receivables!.whole_account);
    expect(d.by_segment.reduce((s, x) => s + x.sales, 0)).toBe(d.commercial_sales);
    expect(d.by_service.reduce((s, x) => s + x.sales, 0)).toBe(d.commercial_sales);
    expect(d.completion.completed!).toBeLessThanOrEqual(
      Math.min(d.completion.ops_done, d.completion.fin_settled!),
    );
  });

  it("cumulative sales: running sum up to the as-of day, linear target to the period end", () => {
    const c = cumulative(
      [
        { day: "2026-11-01", egp: 100 },
        { day: "2026-11-03", egp: 50 },
        { day: "2026-11-03", egp: 25 },
      ],
      "2026-11-01",
      "2026-11-03",
      300,
      "2026-11-30",
    );
    expect(c).toHaveLength(30);
    expect(c[0]).toEqual({ day: "2026-11-01", actual: 100, target: 10 });
    expect(c[2]!.actual).toBe(175);
    expect(c[3]!.actual).toBeNull();
    expect(c[29]!.target).toBe(300);
    const demo = demoDaily();
    expect(demo.reduce((s, r) => s + (r.egp ?? 0), 0)).toBe(864_000);
  });

  it("every figure has its «إزاي اتحسب؟» definition", () => {
    for (const k of [
      "commercial_sales",
      "profit_realized",
      "collections_confirmed",
      "receivables",
      "payables",
      "cash_confirmed",
      "ops_done",
      "fin_settled",
      "completed",
    ])
      expect(METRICS[k]?.formula).toBeTruthy();
  });

  it("money format", () => {
    expect(fmtMoney(864000)).toBe("EGP 864,000");
    expect(fmtMoney(-4800)).toBe("−EGP 4,800");
    expect(fmtMoney(null)).toBe("—");
  });
});

describe("executive alerts", () => {
  const f = ALERT_FIELDS.debt[0]!;
  it("reads thresholds with Arabic digits and separators", () => {
    expect(readSetting("١٬٥٠٠", f)).toBe(1500);
    expect(readSetting("2,000", f)).toBe(2000);
    expect(readSetting("", f)).toMatch(/اكتب/);
    expect(readSetting("-3", f)).toMatch(/أقل حاجة/);
    expect(readSetting("abc", f)).toMatch(/رقم/);
    expect(readSetting("120", ALERT_FIELDS.delayed_target[0]!)).toMatch(/أكتر حاجة/);
  });
  it("every field has a default", () => {
    for (const [k, fs] of Object.entries(ALERT_FIELDS))
      for (const x of fs)
        expect(ALERT_DEFAULTS[k as keyof typeof ALERT_DEFAULTS][x.key]).toBeTypeOf("number");
  });
  it("counts the demo alerts", () => {
    expect(alertCount(demoAlerts())).toBe(3);
    expect(alertCount(undefined)).toBe(0);
    expect(daysBetween("2026-09-20", "2026-11-28")).toBe(demoAlerts().stopped_customer[0]!.days);
  });
});

describe("strategy plan model", () => {
  const months = planMonths("2026-11-01", "2027-02-01");
  it("lists the months of the period", () => {
    expect(months).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthName("2026-12")).toBe("ديسمبر 2026");
  });
  it("spreads a total and keeps the exact sum", () => {
    const m = spread(1000, months.slice(0, 3), "sales");
    expect(Object.values(m).reduce((a, v) => a + v, 0)).toBe(1000);
    expect(spread(12, months, "margin")["2027-02"]).toBe(12);
  });
  it("finds split gaps for additive targets only (S7)", () => {
    const o = {
      ...emptyObjective("sales"),
      months: { "2026-11": 100 },
      allocations: [{ dim: "employee" as const, ref: "a", months: { "2026-11": 60 } }],
    };
    expect(splitGaps(o, ["2026-11"])).toEqual([{ dim: "employee", month: "2026-11", gap: -40 }]);
    expect(splitGaps({ ...o, metric: "margin" }, ["2026-11"])).toEqual([]);
  });
  it("lists what stops approval", () => {
    const p = planProblems(
      { objectives: [{ ...emptyObjective("sales"), weight: 60, months: { "2026-11": 5 } }] },
      ["2026-11", "2026-12"],
    );
    expect(p.some((x) => x.includes("60%"))).toBe(true);
    expect(p.some((x) => x.includes("ديسمبر 2026"))).toBe(true);
    expect(planProblems({ objectives: [] }, ["2026-11"])).toContain("ضيف هدف واحد على الأقل");
  });
  it("reads typed numbers", () => {
    expect(readNum("١٬٢٠٠")).toBe(1200);
    expect(readNum("")).toBeNull();
    expect(readNum("x")).toBeNaN();
  });
});
