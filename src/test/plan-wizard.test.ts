import { describe, expect, it } from "vitest";
import {
  addMonths,
  addValue,
  areaState,
  checklist,
  distribute,
  historyReliable,
  historyWeights,
  insights,
  objectiveTotal,
  presetEnd,
  readyToApprove,
  setAreaShares,
  setObjectiveTotal,
  visionProblems,
  withCompanyMonths,
  addArea,
} from "@/features/strategy/plan-wizard";
import { planProblems, sumMonths, type Objective } from "@/features/strategy/plan";

const M = ["2027-01", "2027-02", "2027-03"];
const sales = (months: Record<string, number>): Objective => ({
  metric: "sales",
  weight: 100,
  months,
  allocations: [],
});

describe("plan wizard — periods and vision", () => {
  it("annual / quarterly presets", () => {
    expect(presetEnd("2027-01", "annual")).toBe("2027-12");
    expect(presetEnd("2026-11", "quarter")).toBe("2027-01");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -11)).toBe("2026-02");
  });
  it("vision needs vision, mission and one value", () => {
    expect(visionProblems({ vision: "", mission: "", values: [] })).toHaveLength(3);
    expect(visionProblems({ vision: "x", mission: "y", values: ["الجودة"] })).toEqual([]);
    expect(addValue(["الجودة"], " الجودة ")).toEqual(["الجودة"]);
    expect(addValue([], "  ")).toEqual([]);
  });
});

describe("plan wizard — distribution", () => {
  it("equal distribution keeps the total exactly", () => {
    const d = distribute(1000, M, "sales");
    expect(sumMonths(d)).toBe(1000);
    expect(d["2027-01"]).toBe(333);
    expect(d["2027-03"]).toBe(334);
  });
  it("weighted distribution follows the weights and keeps the total", () => {
    const d = distribute(1000, M, "sales", { "2027-01": 1, "2027-02": 1, "2027-03": 2 });
    expect(d).toEqual({ "2027-01": 250, "2027-02": 250, "2027-03": 500 });
  });
  it("ratio metrics get the same value every month", () => {
    expect(distribute(12, M, "margin")).toEqual({ "2027-01": 12, "2027-02": 12, "2027-03": 12 });
  });
  it("a new total keeps the monthly shape", () => {
    const o = setObjectiveTotal(sales({ "2027-01": 100, "2027-02": 100, "2027-03": 200 }), 800, M);
    expect(o.months).toEqual({ "2027-01": 200, "2027-02": 200, "2027-03": 400 });
    expect(objectiveTotal(o)).toBe(800);
  });
});

describe("plan wizard — business areas", () => {
  it("shares split every month; the last area takes the rounding; splits follow new months", () => {
    let o = sales({ "2027-01": 1000, "2027-02": 1001, "2027-03": 999 });
    o = addArea(addArea(o, "hotel"), "transport");
    o = setAreaShares(o, { 0: 40, 1: 60 });
    expect(planProblems({ objectives: [o] }, M)).toEqual([]);
    const s = areaState(o, M);
    expect(s.complete).toBe(true);
    expect(s.pct).toBe(100);
    expect(s.remaining).toBe(0);
    // the company months change → the areas keep 40 / 60 and stay balanced
    const o2 = withCompanyMonths(o, distribute(9000, M, "sales"));
    expect(planProblems({ objectives: [o2] }, M)).toEqual([]);
    expect(sumMonths(o2.allocations[0]!.months)).toBe(3600);
  });
  it("never shows 100% before the areas cover the target", () => {
    let o = sales({ "2027-01": 1000, "2027-02": 1000, "2027-03": 1000 });
    o = setAreaShares(addArea(o, "hotel"), { 0: 90 });
    const s = areaState(o, M);
    expect(s.complete).toBe(false);
    expect(s.pct).toBeLessThan(100);
    expect(s.remaining).toBeGreaterThan(0);
  });
});

describe("plan wizard — history and insights never invent data", () => {
  const trend = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}-01`,
      sales: i === 6 ? 300 : 100,
      bookings: 1,
    }));
  it("history needs six months with activity", () => {
    expect(historyReliable(trend(1), "sales")).toBe(false);
    expect(historyWeights(trend(1), "sales", M)).toBeNull();
    expect(historyReliable(trend(8), "sales")).toBe(true);
    expect(historyReliable(trend(8), "receivables")).toBe(false);
  });
  it("too little history → a «missing data» insight from data, plus labeled general ones", () => {
    const xs = insights({ objectives: [sales({ "2027-01": 1 })] }, M, trend(1), []);
    expect(xs.find((x) => x.kind === "missing")?.source).toBe("data");
    expect(xs.filter((x) => x.source === "general").length).toBeGreaterThan(0);
    expect(xs.some((x) => x.kind === "strategy" && x.source === "data")).toBe(false);
  });
});

describe("plan wizard — checklist", () => {
  it("ready only when every blocking check passes", () => {
    const vision = { vision: "v", mission: "m", values: ["الجودة"] };
    const bad = checklist({ objectives: [{ ...sales({ "2027-01": 1 }), weight: 50 }] }, M, vision);
    expect(readyToApprove(bad)).toBe(false);
    const good = checklist(
      { objectives: [sales({ "2027-01": 1, "2027-02": 1, "2027-03": 1 })] },
      M,
      vision,
    );
    expect(readyToApprove(good)).toBe(true);
    // areas are optional: a warning, not a blocker
    expect(good.find((c) => c.key === "areas")?.blocking).toBe(false);
  });
});
