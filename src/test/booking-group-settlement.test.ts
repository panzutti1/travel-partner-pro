import { describe, expect, it } from "vitest";
import { commercialBookings, type SupplierBooking } from "@/features/suppliers/model";
import { groupPayables } from "@/features/finance-desk/model";
import type { Payable } from "@/features/finance-desk/api";

// R26-00771 / 00772 / 00773: one booking for شركة السويس للزيت, three periods with the same hotel.
const period = (p: Partial<SupplierBooking>): SupplierBooking => ({
  reservation_id: "r",
  ref: "R",
  kind: "hotel",
  title: "إيسترن الجلالة",
  customer: "شركة السويس للزيت",
  guest: "أحمد محمد",
  start: null,
  end: null,
  stage: "confirmed",
  cancelled: false,
  currency: "EGP",
  sell: 0,
  cost: 0,
  paid: 0,
  group_id: "g1",
  group_periods: 3,
  ...p,
});
const ex = [
  period({
    reservation_id: "a",
    ref: "R26-00773",
    start: "2026-12-01",
    end: "2026-12-04",
    sell: 29100,
    cost: 24000,
  }),
  period({
    reservation_id: "b",
    ref: "R26-00771",
    start: "2026-11-24",
    end: "2026-11-26",
    sell: 24000,
    cost: 19000,
  }),
  period({
    reservation_id: "c",
    ref: "R26-00772",
    start: "2026-11-26",
    end: "2026-11-28",
    sell: 13800,
    cost: 12000,
    stage: "checked_in",
  }),
];

describe("commercial bookings (one booking, its periods inside)", () => {
  it("three periods of one booking are one booking", () => {
    const list = commercialBookings(ex);
    expect(list).toHaveLength(1);
    const g = list[0]!;
    expect(g.periods.map((p) => p.ref)).toEqual(["R26-00771", "R26-00772", "R26-00773"]);
    expect(g.sell).toBe(66900);
    expect(g.cost).toBe(55000);
    expect(g.start).toBe("2026-11-24");
    expect(g.end).toBe("2026-12-04");
    // the least advanced live period sets the booking's stage
    expect(g.stage).toBe("confirmed");
    expect(g.cancelled).toBe(false);
  });

  it("a booking without a group stays its own booking; currencies stay apart", () => {
    const { group_id: _g, ...lone } = period({
      reservation_id: "x",
      ref: "R26-00900",
      sell: 100,
      cost: 80,
    });
    const list = commercialBookings([
      ...ex,
      lone,
      period({
        reservation_id: "y",
        ref: "R26-00901",
        group_id: "g1",
        currency: "USD",
        sell: 10,
        cost: 8,
      }),
    ]);
    expect(list).toHaveLength(3);
    expect(list.map((g) => `${g.group_id}:${g.currency}:${g.periods.length}`).sort()).toEqual([
      "g1:EGP:3",
      "g1:USD:1",
      "x:EGP:1",
    ]);
  });

  it("cancelled only when every period is; a missing cost hides the total", () => {
    const one = commercialBookings([
      period({ reservation_id: "a", ref: "A", cancelled: true, stage: "cancelled" }),
      period({ reservation_id: "b", ref: "B", cost: null }),
    ])[0]!;
    expect(one.cancelled).toBe(false);
    expect(one.stage).toBe("confirmed");
    expect(one.cost).toBeNull();
    const all = commercialBookings([period({ cancelled: true, stage: "cancelled" })])[0]!;
    expect(all.cancelled).toBe(true);
    expect(all.stage).toBe("cancelled");
  });
});

describe("supplier payables are one row per booking", () => {
  const row = (p: Partial<Payable>): Payable =>
    ({
      reservation_id: "b",
      ref: "R26-00771",
      supplier_id: "s",
      supplier_name: "إيسترن الجلالة",
      supplier_phone: null,
      terms_days: null,
      currency: "EGP",
      cost: 55000,
      paid: 0,
      requested: 0,
      remaining: 18100,
      due_date: "2026-11-21",
      status: "ok",
      periods: 3,
      refs: ["R26-00771", "R26-00772", "R26-00773"],
      request_room: 18100,
      supplier_remaining_confirmed: 18100,
      supplier_payable: 18100,
      direct_collection_planned: 36900,
      ...p,
    }) as Payable;

  it("the supplier card totals the booking once, at the one number 18,100", () => {
    const [g] = groupPayables([row({})], "2026-11-24");
    expect(g!.rows).toHaveLength(1);
    expect(g!.remaining).toBe(18100);
    expect(g!.terms).toBe(3);
  });
});
