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

describe("months, trend, netting advice and price gap", () => {
  it("puts bookings in their service month, one currency", async () => {
    const { monthly, trend } = await import("@/features/party-net/all");
    const rows = allBookings(c, s);
    const m = monthly(rows, "2026-12-15", 3);
    expect(m.currency).toBe("EGP");
    expect(m.months).toEqual([
      { month: "2026-10", sold: 0, bought: 0 },
      { month: "2026-11", sold: 0, bought: 12000 },
      { month: "2026-12", sold: 11400, bought: 0 },
    ]);
    expect(trend(m.months)).toBe("up");
    expect(trend([])).toBeNull();
  });
  it("tells how much of a payment netting can settle", async () => {
    const { nettingAdvice, priceGap } = await import("@/features/party-net/model");
    expect(nettingAdvice({ nettable: 0 })).toBeNull();
    expect(nettingAdvice({ nettable: 5000 }, 3000)).toEqual({ net: 3000, rest: 0, covers: true });
    expect(nettingAdvice({ nettable: 5000 }, 8000)).toEqual({
      net: 5000,
      rest: 3000,
      covers: false,
    });
    expect(nettingAdvice({ nettable: 5000 })).toEqual({ net: 5000, rest: 0, covers: false });
    expect(priceGap(110, 100)).toBe(10);
    expect(priceGap(90, 100)).toBe(-10);
    expect(priceGap(90, null)).toBeNull();
  });
});

describe("balance not spent yet", () => {
  it("shows what is left after the balance and spreads it oldest first", async () => {
    const { owesAfterBalance, spreadBalance } = await import("@/features/customers/summary");
    expect(
      owesAfterBalance([{ currency: "EGP", v: 251950 }], [{ currency: "EGP", balance: 120000 }]),
    ).toEqual([{ currency: "EGP", owes: 251950, balance: 120000, after: 131950, left: 0 }]);
    expect(owesAfterBalance([{ currency: "EGP", v: 100 }], [])).toEqual([]);
    expect(
      spreadBalance(25000, [
        { reservation_id: "a", owes: 20000 },
        { reservation_id: "b", owes: 19900 },
      ]),
    ).toEqual({ a: 20000, b: 5000 });
  });
});
