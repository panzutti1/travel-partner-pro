import { describe, expect, it } from "vitest";
import {
  auditCsv,
  auditFilter,
  costByCurrency,
  headline,
  ageBucket,
  groupRows,
  moneyOf,
  states,
  tabOf,
  type CompletionRow,
} from "@/features/strategy/completion";

const row = (p: Partial<CompletionRow> & { bk: string }): CompletionRow => ({
  rid: null,
  ref: p.bk,
  refs: [],
  customer_id: "c1",
  customer: "عميل",
  segment: "travel_agency",
  seller_id: "s1",
  seller: "موظف",
  services: ["hotel"],
  created: "2026-11-01",
  first_day: "2026-11-02",
  last_day: "2026-11-05",
  ops_done: false,
  fin_settled: false,
  reasons: [],
  sales: 0,
  customer_owed: 0,
  customer_credit: 0,
  customer_by_currency: [],
  customer_due_date: null,
  pending: 0,
  supplier_payable: 0,
  our_credit: 0,
  planned_at_supplier: 0,
  suppliers: [],
  missing_cost: 0,
  ...p,
});

const TODAY = "2026-11-29";
const rows = [
  row({
    bk: "a",
    ops_done: true,
    reasons: ["customer_balance", "supplier_balance"],
    customer_owed: 100,
    supplier_payable: 80,
    last_day: "2026-11-25",
  }),
  row({ bk: "b", ops_done: true, fin_settled: true, last_day: "2026-09-15" }),
  row({ bk: "c", fin_settled: true, last_day: "2026-12-10" }),
  row({
    bk: "d",
    reasons: ["customer_balance", "customer_balance"],
    customer_credit: 20,
    last_day: null,
  }),
];

describe("booking completion", () => {
  it("tabs", () => {
    expect(rows.map(tabOf)).toEqual(["done_open", "closed", "running", "running"]);
  });
  it("three states, each its own share", () => {
    expect(states(rows)).toMatchObject({
      bookings: 4,
      ops: 2,
      fin: 2,
      both: 1,
      opsPct: 50,
      bothPct: 25,
    });
  });
  it("age buckets", () => {
    expect(ageBucket(rows[0]!, TODAY)).toBe("week");
    expect(ageBucket(rows[1]!, TODAY)).toBe("quarter");
    expect(ageBucket(rows[2]!, TODAY)).toBe("upcoming");
    expect(ageBucket(rows[3]!, TODAY)).toBe("upcoming");
  });
  it("group by reason puts a booking under each reason", () => {
    const g = groupRows(rows, "reason", TODAY);
    expect(g[0]).toMatchObject({ key: "customer_balance", customerOwed: 100 });
    expect(g[0]!.rows.map((r) => r.bk)).toEqual(["a", "d"]);
    expect(g.find((x) => x.key === "supplier_balance")!.supplierPayable).toBe(80);
  });
  it("a reason repeated by the server counts the booking once", () => {
    const g = groupRows([rows[3]!], "reason", TODAY);
    expect(g[0]!.rows.length).toBe(1);
  });
  it("one supplier in two currencies is one group entry", () => {
    const s = (cur: string) => ({
      supplier_id: "x",
      supplier: "مورد",
      currency: cur,
      status: "ok",
      payable: 10,
      our_credit: 0,
      planned: 0,
      cost: 0,
      paid: 0,
    });
    const g = groupRows([row({ bk: "e", suppliers: [s("EGP"), s("USD")] })], "supplier", TODAY);
    expect(g).toHaveLength(1);
    expect(g[0]!.rows).toHaveLength(1);
  });
  it("money ignores credits", () => {
    expect(moneyOf(rows)).toEqual({ customerOwed: 100, supplierPayable: 80, pending: 0 });
  });
});

describe("«كشف الحجوزات» look (2026-11-30)", () => {
  const xs = [
    row({
      bk: "a",
      ops_done: true,
      fin_settled: false,
      reasons: ["customer_balance"],
      customer_owed: 100,
      seller_id: "s1",
    }),
    row({ bk: "b", ops_done: true, fin_settled: true, reasons: [] }),
    row({
      bk: "c",
      ops_done: false,
      fin_settled: false,
      reasons: ["supplier_balance"],
      supplier_payable: 50,
      seller_id: "s2",
    }),
  ];
  it("tabs, employee, money state and reason filters", () => {
    const f = { tab: "all" as const, seller: "all", money: "all" as const, reason: "all" };
    expect(auditFilter(xs, f).length).toBe(3);
    expect(auditFilter(xs, { ...f, tab: "done_open" }).map((r) => r.bk)).toEqual(["a"]);
    expect(auditFilter(xs, { ...f, seller: "s2" }).map((r) => r.bk)).toEqual(["c"]);
    expect(auditFilter(xs, { ...f, money: "supplier" }).map((r) => r.bk)).toEqual(["c"]);
    expect(auditFilter(xs, { ...f, money: "settled" }).map((r) => r.bk)).toEqual(["b"]);
    expect(auditFilter(xs, { ...f, reason: "none" }).map((r) => r.bk)).toEqual(["b"]);
  });
  it("headline, costs per currency and the CSV", () => {
    expect(headline(xs[0]!)).toBe("العميل لسه عليه فلوس");
    const r = row({
      bk: "d",
      suppliers: [
        {
          supplier_id: "x",
          supplier: "X",
          currency: "EGP",
          status: "ok",
          payable: 0,
          our_credit: 0,
          planned: 0,
          cost: 10,
          paid: 10,
        },
        {
          supplier_id: "y",
          supplier: "Y",
          currency: "EGP",
          status: "ok",
          payable: 0,
          our_credit: 0,
          planned: 0,
          cost: 5,
          paid: 5,
        },
      ],
    });
    expect(costByCurrency(r)).toEqual([{ currency: "EGP", cost: 15 }]);
    expect(auditCsv(xs).split("\n").length).toBe(4);
  });
});
