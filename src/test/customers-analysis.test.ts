import { describe, expect, it } from "vitest";
import {
  bySegment,
  change,
  concentration,
  donutSlices,
  perfBars,
  quickInsights,
  rankingCsv,
  filterRows,
  mixGrid,
  moveOf,
  movers,
  sortRows,
  totals,
  type CustomerRow,
  type CustomersData,
} from "@/features/strategy/customers";

const row = (p: Partial<CustomerRow> & { id: string }): CustomerRow => ({
  name: p.id,
  segment: "travel_agency",
  mode: "cash",
  credit_limit: null,
  sales: 0,
  sales_prev: 0,
  bookings: 0,
  bookings_prev: 0,
  revenue: 0,
  revenue_prev: 0,
  profit_booking: 0,
  additions: 0,
  profit: 0,
  profit_prev: 0,
  collections: 0,
  collections_prev: 0,
  owed: 0,
  owed_bookings: 0,
  opening_owed: 0,
  missing_cost: 0,
  first_booking: "2026-01-05",
  last_booking: "2026-11-20",
  ...p,
});

const FROM = "2026-11-01";

describe("moveOf", () => {
  it("new when the first booking is in the period", () => {
    expect(moveOf(row({ id: "a", sales: 10, first_booking: "2026-11-03" }), FROM)).toBe("new");
  });
  it("returned when nothing before but an older customer", () => {
    expect(moveOf(row({ id: "a", sales: 10 }), FROM)).toBe("returned");
  });
  it("stopped / idle", () => {
    expect(moveOf(row({ id: "a", sales_prev: 10 }), FROM)).toBe("stopped");
    expect(moveOf(row({ id: "a", owed: 5 }), FROM)).toBe("idle");
  });
  it("±10% band", () => {
    expect(moveOf(row({ id: "a", sales: 110, sales_prev: 100 }), FROM)).toBe("growing");
    expect(moveOf(row({ id: "a", sales: 90, sales_prev: 100 }), FROM)).toBe("declining");
    expect(moveOf(row({ id: "a", sales: 105, sales_prev: 100 }), FROM)).toBe("steady");
  });
});

describe("concentration", () => {
  it("shares, 80% count and level", () => {
    const c = concentration([
      row({ id: "a", sales: 600, profit: 60 }),
      row({ id: "b", sales: 300, profit: 20 }),
      row({ id: "c", sales: 100, profit: 20 }),
      row({ id: "d", owed: 50 }),
    ]);
    expect(c.customers).toBe(3);
    expect(c.top1).toBe(60);
    expect(c.top5).toBe(100);
    expect(c.top1Profit).toBe(60);
    expect(c.to80).toBe(2);
    expect(c.level).toBe("high");
    expect(c.top.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
  it("no buyers", () => {
    expect(concentration([row({ id: "a" })]).level).toBe("none");
  });
});

describe("segments, mix, sort, filter, movers, totals", () => {
  const rows = [
    row({ id: "a", sales: 100, sales_prev: 50, revenue: 80, profit: 8 }),
    row({
      id: "b",
      segment: "individual",
      sales: 20,
      revenue: 20,
      profit: 4,
      first_booking: "2026-11-02",
    }),
    row({ id: "c", sales_prev: 40, owed: 30 }),
  ];
  it("bySegment counts buyers only and keeps the order", () => {
    const s = bySegment(rows);
    expect(s.map((x) => x.segment)).toEqual(["travel_agency", "individual"]);
    expect(s[0]).toMatchObject({ customers: 1, sales: 100, sales_prev: 90, owed: 30 });
  });
  it("mixGrid orders services by sales", () => {
    const g = mixGrid([
      {
        segment: "individual",
        service: "hotel",
        sales: 5,
        bookings: 1,
        revenue: 5,
        profit_booking: 1,
      },
      {
        segment: "travel_agency",
        service: "transport",
        sales: 50,
        bookings: 1,
        revenue: 0,
        profit_booking: 0,
      },
      {
        segment: "travel_agency",
        service: "hotel",
        sales: 10,
        bookings: 1,
        revenue: 10,
        profit_booking: 1,
      },
    ]);
    expect(g.services).toEqual(["transport", "hotel"]);
    expect(g.segments).toEqual(["travel_agency", "individual"]);
    expect(g.cell("individual", "transport")).toBeNull();
  });
  it("sorts by margin and by change", () => {
    expect(sortRows(rows, "margin", "desc").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortRows(rows, "change", "desc")[0]!.id).toBe("b");
  });
  it("filters", () => {
    expect(
      filterRows(rows, { q: "", segment: "individual", move: "" }, FROM).map((r) => r.id),
    ).toEqual(["b"]);
    expect(
      filterRows(rows, { q: "", segment: "", move: "stopped" }, FROM).map((r) => r.id),
    ).toEqual(["c"]);
  });
  it("movers", () => {
    const m = movers(rows, FROM);
    expect(m.growing.map((r) => r.id)).toEqual(["a"]);
    expect(m.new.map((r) => r.id)).toEqual(["b"]);
    expect(m.stopped.map((r) => r.id)).toEqual(["c"]);
  });
  it("totals add supplier-side additions to profit (= the executive figure)", () => {
    const d: CustomersData = {
      from: FROM,
      to: "2026-11-30",
      as_of: "2026-11-29",
      owed_as_of: "2026-11-29",
      previous: { from: "2026-10-01", to: "2026-10-29" },
      data_since: "2026-11-01",
      fx_missing: [],
      customers: rows,
      mix: [],
      supplier_additions: -2,
      supplier_additions_prev: 0,
    };
    const t = totals(d);
    expect(t.profit).toBe(10);
    expect(t.margin).toBe(10);
    expect(t.buyers).toBe(2);
    expect(t.buyers_prev).toBe(2);
    expect(change(t.sales, t.sales_prev)).toBe(33.3);
  });
});

// ---------------------------------------------------------------- the redesigned page's helpers

const data = (customers: CustomerRow[]): CustomersData => ({
  from: FROM,
  to: "2026-11-30",
  as_of: "2026-11-29",
  owed_as_of: "2026-11-29",
  previous: { from: "2026-10-01", to: "2026-10-30" },
  data_since: null,
  fx_missing: [],
  customers,
  mix: [],
  supplier_additions: 0,
  supplier_additions_prev: 0,
});

describe("perfBars", () => {
  const rows = [
    row({ id: "a", sales: 600, profit: 50, bookings: 1 }),
    row({ id: "b", sales: 300, profit: -20, bookings: 4 }),
    row({ id: "c", sales: 100, profit: 150, bookings: 0 }),
  ];
  it("ranks by the chosen metric with its share of that metric", () => {
    const s = perfBars(rows, "sales");
    expect(s.bars.map((b) => b.id)).toEqual(["a", "b", "c"]);
    expect(s.bars.map((b) => b.share)).toEqual([60, 30, 10]);
    expect(perfBars(rows, "bookings").bars.map((b) => b.id)).toEqual(["b", "a"]);
  });
  it("negative profit is left out of the shares", () => {
    const p = perfBars(rows, "profit");
    expect(p.bars.map((b) => b.id)).toEqual(["c", "a"]);
    expect(p.total).toBe(200);
    expect(p.bars[0]?.share).toBe(75);
  });
  it("limit keeps the count of everyone", () => {
    const p = perfBars(rows, "sales", 2);
    expect(p.bars).toHaveLength(2);
    expect(p.count).toBe(3);
  });
});

describe("donutSlices", () => {
  it("top five + the rest add up to 100", () => {
    const rows = [700, 100, 50, 40, 30, 20, 20, 20, 10, 10].map((s, i) =>
      row({ id: `c${i}`, sales: s }),
    );
    const sl = donutSlices(concentration(rows));
    expect(sl).toHaveLength(6);
    expect(sl[5]?.id).toBe("rest");
    expect(Math.round(sl.reduce((t, x) => t + x.share, 0) * 10) / 10).toBe(100);
  });
  it("no «rest» slice with five customers or fewer", () => {
    const sl = donutSlices(concentration([row({ id: "a", sales: 1 }), row({ id: "b", sales: 3 })]));
    expect(sl.map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("quickInsights", () => {
  it("only facts from the figures", () => {
    const n = quickInsights(
      data([
        row({
          id: "big",
          name: "الكبير",
          sales: 900,
          sales_prev: 500,
          mode: "credit",
          credit_limit: 100,
          owed: 300,
        }),
        row({ id: "s", sales: 100, sales_prev: 200, missing_cost: 2 }),
      ]),
    );
    expect(n.some((x) => x.includes("«الكبير» لوحده 90%"))).toBe(true);
    expect(n.some((x) => x.includes("1 بيكبر") && x.includes("1 بيقل"))).toBe(true);
    expect(n.some((x) => x.includes("فوق الحد"))).toBe(true);
    expect(n.some((x) => x.includes("من غير تكلفة"))).toBe(true);
  });
  it("nothing to say with no sales", () => {
    expect(quickInsights(data([]))).toEqual([]);
  });
});

describe("rankingCsv", () => {
  it("BOM, Arabic header, quotes commas", () => {
    const csv = rankingCsv([row({ id: "x", name: "شركة, وادي", sales: 10 })], FROM, () => "B2B");
    expect(csv.startsWith("\uFEFF#,العميل")).toBe(true);
    expect(csv).toContain('"شركة, وادي"');
  });
});
