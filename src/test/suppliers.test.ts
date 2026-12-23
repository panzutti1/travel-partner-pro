import { describe, expect, it } from "vitest";
import {
  filterBookings,
  filterCounts,
  filterSuppliers,
  supTotals,
  initials,
  lateSuppliers,
  owedByUs,
  owedToUs,
  supplierTags,
  type SupplierBooking,
  type SupplierRow,
} from "@/features/suppliers/model";

const row = (p: Partial<SupplierRow>): SupplierRow => ({
  id: p.name ?? "x",
  code: "SUP-1",
  name: "x",
  category: null,
  types: [],
  is_customer: false,
  is_individual: false,
  status: "active",
  is_demo: false,
  contact: null,
  hotels: [],
  services: [],
  offers: 0,
  contracted: false,
  bookings: 0,
  live: 0,
  last_date: null,
  owed: null,
  ...p,
});
const hotel = (contract_mode: string, role: "owner" | "agent" = "owner") => ({
  id: "h",
  name: "فندق النيل",
  city: "الغردقة",
  stars: 5,
  contract_mode,
  cover_path: null,
  role,
});

const rows = [
  row({
    name: "فندق النيل (مورد)",
    hotels: [hotel("contracted")],
    contracted: true,
    bookings: 9,
    types: ["hotel"],
  }),
  row({ name: "سيتي هوتيل", types: ["hotel"], hotels: [hotel("on_request")], bookings: 2 }),
  row({
    name: "ترافكو وسيط",
    types: ["agency"],
    hotels: [hotel("contracted", "agent")],
    contracted: true,
    owed: { EGP: 500 },
  }),
  row({
    name: "سوبر جيت",
    types: ["transport"],
    services: ["transport"],
    is_customer: true,
    last_date: "2026-12-01",
  }),
  row({ name: "Demo Air", types: ["flight"], services: ["flight"], is_demo: true }),
];

describe("suppliers directory", () => {
  it("tags how we deal with each supplier", () => {
    expect(supplierTags(rows[0]!)).toEqual(["hotel_contracted"]);
    expect(supplierTags(rows[1]!)).toEqual(["hotel_outside"]);
    expect(supplierTags(rows[2]!)).toEqual(["agency"]);
    expect(supplierTags(rows[3]!)).toEqual(["service", "both"]);
  });

  it("filters, searches Arabic loosely and sorts", () => {
    const names = (f: Parameters<typeof filterSuppliers>[1]) =>
      filterSuppliers(rows, f).map((r) => r.name);
    const base = { q: "", filter: "all" as const, sort: "bookings" as const, demo: true };
    expect(names({ ...base, filter: "contracted" })).toEqual(["فندق النيل (مورد)", "ترافكو وسيط"]);
    expect(names({ ...base, filter: "outside", demo: false })).toEqual(["سيتي هوتيل", "سوبر جيت"]);
    expect(names({ ...base, filter: "hotels" })).toHaveLength(2);
    expect(names({ ...base, filter: "both" })).toEqual(["سوبر جيت"]);
    // «الغردقه» finds the hotel city written «الغردقة»; words in any order
    expect(names({ ...base, q: "الغردقه فندق" })).toContain("فندق النيل (مورد)");
    expect(names({ ...base, q: "نقل" })).toEqual(["سوبر جيت"]);
    expect(names({ ...base, sort: "owed" })[0]).toBe("ترافكو وسيط");
    expect(names({ ...base, sort: "recent" })[0]).toBe("سوبر جيت");
    expect(filterCounts(rows, false)).toMatchObject({
      all: 4,
      contracted: 2,
      outside: 2,
      service: 1,
    });
  });

  it("money and bookings chips, like the customers' ones", () => {
    const money = [
      row({ name: "أ", owed: { EGP: 300 }, bookings: 3 }),
      row({ name: "ب", owed: { EGP: 0 }, ours: { EGP: { balance: 1000, insurance: 0 } }, bookings: 1 }),
      row({ name: "ج", ours: { EGP: { balance: 0, insurance: 5000 } } }),
    ];
    const late = lateSuppliers(
      [
        { supplier_id: "أ", due_date: "2026-11-30", remaining: 300 },
        { supplier_id: "ب", due_date: "2026-11-30", remaining: 0 },
        { supplier_id: "ج", due_date: "2026-12-05", remaining: 100 },
      ],
      "2026-12-01",
    );
    expect([...late]).toEqual(["أ"]);
    const names = (filter: Parameters<typeof filterSuppliers>[1]["filter"]) =>
      filterSuppliers(money, { q: "", filter, sort: "name", demo: true, late }).map((r) => r.name);
    expect(names("owed")).toEqual(["أ"]);
    expect(names("late")).toEqual(["أ"]);
    expect(names("balance")).toEqual(["ب"]);
    expect(names("insurance")).toEqual(["ج"]);
    expect(names("none")).toEqual(["ج"]);
    expect(filterCounts(money, true, late)).toMatchObject({ owed: 1, late: 1, balance: 1, insurance: 1, none: 1 });
    // without the payables nobody is late
    expect(filterCounts(money, true)).toMatchObject({ late: 0 });
  });

  it("bookings tab filters and initials", () => {
    const b = (p: Partial<SupplierBooking>): SupplierBooking => ({
      reservation_id: "r",
      ref: "R1",
      kind: "hotel",
      title: "",
      customer: "",
      guest: "",
      start: "2026-12-01",
      end: "2026-12-03",
      stage: "confirmed",
      cancelled: false,
      currency: "EGP",
      sell: 1,
      cost: null,
      paid: null,
      ...p,
    });
    const list = [
      b({}),
      b({ stage: "checked_in", start: "2026-10-01", end: "2026-10-03" }),
      b({ cancelled: true, stage: "cancelled" }),
    ];
    expect(filterBookings(list, "live", "2026-11-16")).toHaveLength(1);
    expect(filterBookings(list, "upcoming", "2026-11-16")).toHaveLength(1);
    expect(filterBookings(list, "done", "2026-11-16")).toHaveLength(1);
    expect(filterBookings(list, "cancelled", "2026-11-16")).toHaveLength(1);
    expect(initials("فندق النيل (مورد)")).toBe("فا");
  });

  it("what we owe him and what is ours with him", () => {
    const pay = (currency: string, remaining: number) => ({
      reservation_id: "r",
      ref: "R",
      title: "",
      customer: "",
      start: null,
      currency,
      cost: 0,
      paid: 0,
      requested: 0,
      remaining,
      due_date: null,
    });
    expect(owedByUs({ payables: [pay("EGP", 100), pay("EGP", 50), pay("USD", 10)] })).toEqual({
      EGP: 150,
      USD: 10,
    });
    expect(
      owedToUs({
        insurance: [
          { currency: "EGP", balance: 5000, overpaid: 200 },
          { currency: "USD", balance: 0, overpaid: 0 },
        ],
        balances: {
          customer: [{ currency: "EGP", charged: 0, received: 0, remaining: 300, net_balance: 0 }],
          supplier: [],
        },
      }),
    ).toEqual({ EGP: 500 });
    expect(owedToUs({ insurance: null, balances: null })).toEqual({});
  });
});

describe("supplier balance pools", () => {
  it("spreads the balance over the oldest bookings, never above what is owed", async () => {
    const { fillOldest } = await import("@/features/suppliers/pools");
    const rows = [
      { reservation_id: "a", remaining: 100 },
      { reservation_id: "b", remaining: 300 },
      { reservation_id: "c", remaining: 50 },
    ];
    expect(fillOldest(150, rows)).toEqual({ a: "100", b: "50" });
    expect(fillOldest(1000, rows)).toEqual({ a: "100", b: "300", c: "50" });
    expect(fillOldest(0, rows)).toEqual({});
  });
  it("moves money between the balance and the insurance, both ways, never above the pool", async () => {
    const { afterMove } = await import("@/features/suppliers/pools");
    const pools = { balance: 5000, insurance: 7500 };
    expect(afterMove(pools, "balance", 1000.5)).toEqual({ balance: 3999.5, insurance: 8500.5 });
    expect(afterMove(pools, "insurance", 7500)).toEqual({ balance: 12500, insurance: 0 });
    expect(afterMove(pools, "balance", 5000.01)).toBeNull();
    expect(afterMove(pools, "balance", 0)).toBeNull();
    expect(afterMove(pools, "balance", NaN)).toBeNull();
  });
  it("«مستحق لينا» counts our balance, never the insurance", async () => {
    const { owedToUs } = await import("@/features/suppliers/model");
    expect(
      owedToUs({
        insurance: [{ currency: "EGP", balance: 7000, overpaid: 200 }],
        pools: [{ currency: "EGP", balance: 5000, insurance: 2000 }],
        balances: null,
      }),
    ).toEqual({ EGP: 5200 });
  });
});

describe("our balance and insurance with a supplier (tiles)", () => {
  it("splits the pools per currency and drops zeros", async () => {
    const { poolTotals } = await import("@/features/suppliers/model");
    expect(
      poolTotals({
        pools: [
          { currency: "EGP", balance: 5000, insurance: 20000 },
          { currency: "USD", balance: 0, insurance: 300 },
        ],
      }),
    ).toEqual({ balance: { EGP: 5000 }, insurance: { EGP: 20000, USD: 300 } });
    expect(poolTotals({ pools: null })).toEqual({ balance: {}, insurance: {} });
  });
});

describe("cards on top of «كل الموردين» (owner 2026-12-02)", () => {
  it("adds money per currency over the shown suppliers", () => {
    const a = row({ id: "a", bookings: 3, done: 1, bought: { EGP: 1000 }, bought_done: { EGP: 400 },
      owed: { EGP: 300 }, owed_done: { EGP: 100 }, owed_open: { EGP: 50 },
      ours: { EGP: { balance: 50, insurance: 200 } } });
    const b = row({ id: "b", bookings: 2, done: 2, bought: { EGP: 500, USD: 10 }, owed: {}, ours: {} });
    const late = [
      { supplier_id: "a", currency: "EGP", remaining: 120, due_date: "2026-11-01", stage: "checked_in" },
      { supplier_id: "a", currency: "EGP", remaining: 30, due_date: "2026-11-02", stage: "confirmed" },
      { supplier_id: "a", currency: "EGP", remaining: 80, due_date: "2026-12-30" },
      { supplier_id: "x", currency: "EGP", remaining: 999, due_date: "2026-11-01" },
    ];
    const t = supTotals([a, b], late, "2026-12-02");
    expect(t.bought).toEqual({ EGP: 1500, USD: 10 });
    expect(t.boughtDone).toEqual({ EGP: 400 });
    expect(t.boughtExpected).toEqual({ EGP: 1100, USD: 10 });
    expect(t.owed).toEqual({ EGP: 300 });
    expect(t.owing).toBe(1);
    expect(t.balance).toEqual({ EGP: 50 });
    expect(t.insurance).toEqual({ EGP: 200 });
    expect(t.owedDone).toEqual({ EGP: 100 });
    expect(t.owedOpen).toEqual({ EGP: 50 });
    expect(t.owedLive).toEqual({ EGP: 150 });
    expect(t.late).toEqual({ EGP: 150 });
    expect(t.lateDone).toEqual({ EGP: 120 });
    expect(t.lateLive).toEqual({ EGP: 30 });
    expect(t.lateSuppliers).toBe(1);
    expect([t.bookings, t.done, t.live]).toEqual([5, 3, 2]);
  });
  it("hides money cards for readers without costs", () => {
    const t = supTotals([row({ id: "a", owed: null, ours: null, bought: null })], [], "2026-12-02");
    expect([t.money, t.payables, t.pools]).toEqual([false, false, false]);
  });
});
