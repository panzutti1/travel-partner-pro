import { describe, expect, it } from "vitest";
import {
  ageOf,
  boardTotals,
  buildBoard,
  filterBoard,
  needsFollow,
  sortBoard,
  statusText,
} from "@/features/receivables/board";
import type { CollectionNote, Receivable } from "@/features/receivables/model";
import type { ReceivablesMeta } from "@/features/receivables/api";

const TODAY = "2026-12-05";
const rec = (over: Partial<Receivable>): Receivable => ({
  reservation_id: "r1",
  ref: "R26-00001",
  customer_id: "c1",
  customer_name: "شركة النيل",
  payment_mode: "cash",
  is_demo: false,
  phone: "01001234567",
  currency: "EGP",
  due: 1000,
  paid: 0,
  outstanding: 1000,
  at_supplier: 0,
  start_date: "2026-12-01",
  end_date: "2026-12-03",
  status: "confirmed",
  days_late: 4,
  title: "فندق",
  created_by_name: "Moaz",
  ...over,
});
const meta: ReceivablesMeta = {
  from: "2026-12-01",
  to: TODAY,
  prev_from: "2026-11-26",
  prev_to: "2026-11-30",
  customers: [
    { id: "c1", segment: "travel_agency" },
    { id: "c2", segment: "individual" },
  ],
  bookings: [
    { id: "r1", created_on: "2026-11-20", seller: "u1", seller_name: "احمد" },
    { id: "r2", created_on: "2026-11-21", seller: "u2", seller_name: "عاطف" },
    { id: "r3", created_on: "2026-11-22", seller: "u1", seller_name: "احمد" },
  ],
  collected: [{ customer: "c1", currency: "EGP", amount: 500, prev: 250 }],
};
const note = (over: Partial<CollectionNote>): CollectionNote => ({
  id: "n1",
  party_id: "c1",
  kind: "reminder",
  promised_date: null,
  amount: null,
  currency: "EGP",
  refs: [],
  note: "",
  created_at: "2026-11-20T10:00:00Z",
  created_by_name: "x",
  ...over,
});

describe("collection board (owner 2026-12-05)", () => {
  it("ages: not due / within 7 days / late ≤ 7 / 8–30 / > 30", () => {
    expect([null, -10, -7, 0, 1, 7, 8, 30, 31].map(ageOf)).toEqual([
      "not_due",
      "not_due",
      "soon",
      "soon",
      "late7",
      "late7",
      "late30",
      "late30",
      "late30p",
    ]);
  });

  it("one row per customer and currency, money only from receivables, type / seller / collected from meta", () => {
    const rows = [
      rec({}),
      rec({ reservation_id: "r3", ref: "R26-00003", outstanding: 3000, days_late: 40 }),
      rec({
        reservation_id: null,
        ref: "رصيد افتتاحي",
        outstanding: 200,
        days_late: 10,
        status: "opening",
      }),
      rec({
        reservation_id: "r2",
        customer_id: "c2",
        customer_name: "علي",
        outstanding: 700,
        days_late: -3,
      }),
    ];
    const b = buildBoard(rows, meta, [], TODAY);
    const nile = b.find((c) => c.customer_id === "c1")!;
    expect(nile.total).toBe(4200);
    expect(nile.bookingCount).toBe(2);
    expect(nile.segment).toBe("travel_agency");
    expect(nile.owner).toBe("احمد");
    expect(nile.ages).toEqual({ not_due: 0, soon: 0, late7: 1000, late30: 200, late30p: 3000 });
    expect(nile.status).toBe("late");
    expect(statusText(nile)).toBe("متأخر (40 يوم)");
    expect(nile.collected).toBe(500);
    const ali = b.find((c) => c.customer_id === "c2")!;
    expect(ali.status).toBe("soon");
    expect(statusText(ali)).toBe("مستحق خلال 3 أيام");

    const t = boardTotals(b, TODAY);
    expect(t.total).toBe(4900);
    expect(t.late).toBe(3200);
    expect(t.soon).toBe(700);
    expect(t.collected).toBe(500);
    expect(t.collectedChange).toBe(100);
    expect(t.follow).toBe(1);
  });

  it("follow-up, filters, search and sort", () => {
    const rows = [
      rec({}),
      rec({
        reservation_id: "r2",
        ref: "R26-00777",
        customer_id: "c2",
        customer_name: "أحمد علي",
        phone: "0122",
        outstanding: 50,
        days_late: -20,
      }),
    ];
    const recent = buildBoard(rows, meta, [note({ created_at: "2026-12-03T09:00:00Z" })], TODAY);
    expect(needsFollow(recent.find((c) => c.customer_id === "c1")!, TODAY)).toBe(false);
    const b = buildBoard(rows, meta, [note({})], TODAY);
    expect(needsFollow(b.find((c) => c.customer_id === "c1")!, TODAY)).toBe(true);
    const base = { q: "", status: "" as const, age: "" as const, segment: "", owner: "" };
    expect(filterBoard(b, { ...base, q: "احمد" }, TODAY).map((c) => c.customer_id)).toEqual(["c2"]);
    expect(filterBoard(b, { ...base, q: "777" }, TODAY).map((c) => c.customer_id)).toEqual(["c2"]);
    expect(filterBoard(b, { ...base, status: "late" }, TODAY).map((c) => c.customer_id)).toEqual([
      "c1",
    ]);
    expect(
      filterBoard(b, { ...base, segment: "individual" }, TODAY).map((c) => c.customer_id),
    ).toEqual(["c2"]);
    expect(filterBoard(b, { ...base, owner: "عاطف" }, TODAY).map((c) => c.customer_id)).toEqual([
      "c2",
    ]);
    expect(filterBoard(b, { ...base, age: "not_due" }, TODAY).map((c) => c.customer_id)).toEqual([
      "c2",
    ]);
    expect(sortBoard(b, "total", "desc").map((c) => c.customer_id)).toEqual(["c1", "c2"]);
    expect(sortBoard(b, "status", "desc").map((c) => c.customer_id)).toEqual(["c1", "c2"]);
  });
});
