import { describe, expect, it } from "vitest";
import {
  cardTotals,
  filterStaff,
  shareOf,
  sortStaff,
  splitStaff,
  staffTotals,
  targetScore,
  type StaffData,
  type StaffRow,
} from "@/features/strategy/staff";

const row = (p: Partial<StaffRow> & { id: string }): StaffRow => ({
  name: p.id,
  avatar: null,
  job_title: null,
  active: true,
  management: false,
  roles: [],
  sales: 0,
  sales_prev: 0,
  bookings: 0,
  bookings_prev: 0,
  revenue: 0,
  revenue_prev: 0,
  profit: 0,
  profit_prev: 0,
  collections: 0,
  collections_prev: 0,
  owed: 0,
  late_bookings: 0,
  new_customers: 0,
  new_customers_prev: 0,
  customers: 0,
  services: [],
  missing_cost: 0,
  last_sale: null,
  targets: [],
  ...p,
});

describe("staff performance", () => {
  const rows = [
    row({ id: "gm", management: true, sales: 1000, revenue: 1000, profit: 100 }),
    row({ id: "a", sales: 300, sales_prev: 200, revenue: 300, profit: 60 }),
    row({ id: "b", sales: 100, revenue: 100, profit: 5, new_customers: 2 }),
  ];
  it("management apart", () => {
    const p = splitStaff(rows);
    expect(p.staff.map((r) => r.id)).toEqual(["a", "b"]);
    expect(p.management.map((r) => r.id)).toEqual(["gm"]);
  });
  it("sorts by margin", () => {
    expect(sortStaff(rows, "margin", "desc").map((r) => r.id)).toEqual(["a", "gm", "b"]);
  });
  it("target score caps at 100 and skips unmeasured", () => {
    expect(
      targetScore([
        { metric: "sales", title: null, target_cum: 10, actual: 15, pct: 150, state: "measured" },
        { metric: "profit", title: null, target_cum: 10, actual: 6, pct: 60, state: "measured" },
        {
          metric: "margin",
          title: null,
          target_cum: 10,
          actual: null,
          pct: null,
          state: "no_data",
        },
      ]),
    ).toBe(80);
    expect(targetScore([])).toBeNull();
  });
  it("totals add the account additions (= the executive profit)", () => {
    const d: StaffData = {
      from: "2026-11-01",
      to: "2026-11-30",
      as_of: "2026-11-29",
      owed_as_of: "2026-11-29",
      previous: { from: "2026-10-01", to: "2026-10-29" },
      data_since: null,
      fx_missing: [],
      plan: null,
      staff: rows,
      additions: 35,
      additions_prev: 0,
    };
    const t = staffTotals(d);
    expect(t.profit).toBe(200);
    expect(t.margin).toBe(14.3);
    expect(t.new_customers).toBe(2);
    expect(t.sellers).toBe(2);
    expect(shareOf(rows[1]!, rows)).toBe(21.4);
  });
});

describe("staff page filters and cards (reference 2026-11-30)", () => {
  const t = (pct: number) => ({
    metric: "sales",
    title: null,
    target_cum: 1,
    actual: 1,
    pct,
    state: "measured",
  });
  const rows = [
    row({
      id: "a",
      sales: 100,
      sales_prev: 50,
      revenue: 100,
      revenue_prev: 100,
      profit: 10,
      profit_prev: 5,
      collections: 40,
      collections_prev: 20,
      new_customers: 2,
      new_customers_prev: 1,
      targets: [t(80)],
    }),
    row({ id: "b", sales: 300, revenue: 300, profit: 30, targets: [t(120)] }),
    row({ id: "g", management: true, sales: 1000, revenue: 1000, profit: 100 }),
  ];
  it("department and employee filters", () => {
    expect(filterStaff(rows, "sales", "all").map((r) => r.id)).toEqual(["a", "b"]);
    expect(filterStaff(rows, "management", "all").map((r) => r.id)).toEqual(["g"]);
    expect(filterStaff(rows, "all", "b").map((r) => r.id)).toEqual(["b"]);
  });
  it("cards: sellers, target average (each ≤ 100), margin points, additions only for the whole company", () => {
    const c = cardTotals(filterStaff(rows, "sales", "all"), null);
    expect(c.sellers).toBe(2);
    expect(c.sales).toBe(400);
    expect(c.target).toBe(90);
    expect(c.margin).toBe(10);
    const w = cardTotals(rows, { now: 140, prev: 0 });
    expect(w.margin).toBe(20);
    expect(cardTotals([], null).target).toBeNull();
  });
});
