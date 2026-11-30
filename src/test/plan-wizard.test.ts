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
  allocate,
  withCompanyMonth,
  extraProblems,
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
    expect(d["2027-01"]).toBe(334);
    expect(d["2027-03"]).toBe(333);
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

describe("plan wizard — review fixes", () => {
  it("allocation never goes negative and always adds up", () => {
    expect(allocate(11, [1, 1, 0], "sales")).toEqual([6, 5, 0]);
    expect(distribute(5, M, "bookings", { "2027-01": 1, "2027-02": 1, "2027-03": 0 })).toEqual({
      "2027-01": 3,
      "2027-02": 2,
      "2027-03": 0,
    });
    let o = sales({ "2027-01": 11, "2027-02": 11, "2027-03": 11 });
    o = setAreaShares(addArea(addArea(addArea(o, "hotel"), "transport"), "visa"), {
      0: 50,
      1: 50,
      2: 0,
    });
    for (const a of o.allocations)
      for (const v of Object.values(a.months)) expect(v >= 0).toBe(true);
    expect(planProblems({ objectives: [o] }, M)).toEqual([]);
  });
  it("a new total spreads equally when only some months were typed", () => {
    const o = setObjectiveTotal(sales({ "2027-01": 100000 }), 300000, M);
    expect(o.months).toEqual({ "2027-01": 100000, "2027-02": 100000, "2027-03": 100000 });
  });
  it("one month typed by hand keeps the other months of the splits", () => {
    let o = sales({ "2027-01": 100, "2027-02": 100, "2027-03": 100 });
    o = {
      ...o,
      allocations: [
        { dim: "employee", ref: "a", months: { "2027-01": 100, "2027-02": 0, "2027-03": 50 } },
        { dim: "employee", ref: "b", months: { "2027-01": 0, "2027-02": 100, "2027-03": 50 } },
      ],
    };
    const o2 = withCompanyMonth(o, "2027-03", 200);
    expect(o2.allocations[0]!.months).toEqual({ "2027-01": 100, "2027-02": 0, "2027-03": 100 });
    expect(o2.allocations[1]!.months).toEqual({ "2027-01": 0, "2027-02": 100, "2027-03": 100 });
    const o3 = withCompanyMonth(o, "2027-03", null);
    expect(o3.allocations[0]!.months["2027-03"]).toBeUndefined();
    expect(planProblems({ objectives: [o3] }, ["2027-01", "2027-02"])).toEqual([]);
  });
  it("bulk changes drop months the company no longer has", () => {
    let o = sales({ "2027-01": 100, "2027-02": 100, "2027-03": 100 });
    o = setAreaShares(addArea(o, "hotel"), { 0: 100 });
    const o2 = withCompanyMonths(o, { "2027-01": 100, "2027-02": 100 });
    expect(o2.allocations[0]!.months["2027-03"]).toBeUndefined();
  });
  it("areas are not complete while company months are missing; margin areas need every month", () => {
    let o = sales({ "2027-01": 100 });
    o = setAreaShares(addArea(o, "hotel"), { 0: 100 });
    expect(areaState(o, M).complete).toBe(false);
    const m: Objective = {
      metric: "margin",
      weight: 0,
      months: { "2027-01": 10 },
      allocations: [],
    };
    const m2 = { ...m, allocations: [{ dim: "service" as const, ref: "hotel", months: {} }] };
    expect(areaState(m2, M).complete).toBe(false);
  });
  it("server rules mirrored: margin ≤ 100, weights 0–100, no repeated line", () => {
    const xs = extraProblems({
      objectives: [
        { metric: "margin", weight: 120, months: { "2027-01": 130 }, allocations: [] },
        {
          ...sales({}),
          allocations: [
            { dim: "service", ref: "hotel", months: {} },
            { dim: "service", ref: "hotel", months: {} },
          ],
        },
      ],
    });
    expect(xs.length).toBe(3);
  });
  it("loading history says nothing about missing data; the seasonality check stays inside the plan months", () => {
    const t = Array.from({ length: 12 }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}-01`,
      sales: i === 6 || i === 7 ? 1000 : 100,
      bookings: 1,
    }));
    const o = sales({ "2027-01": 100, "2027-02": 100, "2027-03": 100 });
    expect(
      insights({ objectives: [o] }, M, undefined, [], "loading").some(
        (x) => x.kind === "missing" && x.source === "data",
      ),
    ).toBe(false);
    const xs = insights({ objectives: [o] }, M, t, [], "ready");
    expect(xs.some((x) => x.what.includes("يوليو"))).toBe(false);
    expect(insights({ objectives: [] }, M, t, [], "ready").some((x) => x.kind === "missing")).toBe(
      false,
    );
  });
});
