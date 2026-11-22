import { describe, expect, it } from "vitest";
import { allBookings, byYear, filterAll, partyTotals } from "@/features/party-net/all";
import type { CustomerProfile } from "@/features/customers/model";
import type { SupplierProfile } from "@/features/suppliers/model";

const c = {
  stats: {
    money: [{ currency: "EGP", sold: 11400, paid: 0, owes: 11400, over: 0, profit: 1400 }],
    by_year: [{ year: 2026, bookings: 1 }],
  },
  bookings: [
    {
      reservation_id: "r1",
      ref: "R1",
      kind: "hotel",
      title: "فندق",
      guest: "أحمد",
      start: "2026-12-08",
      end: "2026-12-10",
      stage: "confirmed",
      cancelled: false,
      currency: "EGP",
      due: 11400,
      paid: 0,
      owes: 11400,
    },
  ],
} as unknown as CustomerProfile;
const s = {
  stats: {
    money: [{ currency: "EGP", sell: 13400, cost: 12000, profit: 1400 }],
    by_year: [
      { year: 2026, bookings: 1 },
      { year: 2025, bookings: 2 },
    ],
  },
  balances: {
    customer: [],
    supplier: [{ currency: "EGP", owed: 12000, paid: 2000, remaining: 10000, net_balance: 0 }],
  },
  bookings: [
    {
      reservation_id: "r2",
      ref: "R2",
      kind: "hotel",
      title: "نايل",
      customer: "روز",
      guest: "",
      start: "2026-11-16",
      end: "2026-11-18",
      stage: "hotel_confirmation",
      cancelled: false,
      currency: "EGP",
      sell: 13400,
      cost: 12000,
      paid: 2000,
    },
  ],
} as unknown as SupplierProfile;

describe("customer + supplier on one page", () => {
  it("adds both sides per currency", () => {
    const t = partyTotals(c, s);
    expect(t.sold).toEqual({ EGP: 11400 });
    expect(t.bought).toEqual({ EGP: 12000 });
    expect(t.volume).toEqual({ EGP: 23400 });
    expect(t.profit).toEqual({ EGP: 2800 });
    expect(t.paidHim).toEqual({ EGP: 2000 });
    expect(t.owesUs).toEqual({ EGP: 11400 });
  });
  it("lists every booking with its side, newest first", () => {
    const rows = allBookings(c, s);
    expect(rows.map((r) => [r.ref, r.side, r.left])).toEqual([
      ["R1", "customer", 11400],
      ["R2", "supplier", 10000],
    ]);
    expect(filterAll(rows, "supplier").map((r) => r.ref)).toEqual(["R2"]);
    expect(filterAll(rows, "live")).toHaveLength(2);
    expect(byYear(c, s)).toEqual([
      { year: 2026, customer: 1, supplier: 1 },
      { year: 2025, customer: 0, supplier: 2 },
    ]);
  });
});
