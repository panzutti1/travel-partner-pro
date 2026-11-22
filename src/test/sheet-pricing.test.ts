import { describe, expect, it } from "vitest";
import {
  pricingState,
  roomsFromAmend,
  roomsFromQuote,
  unitsOf,
  type PricePeriod,
} from "@/features/hotel-bookings/sheet-pricing";
import type { StayQuote } from "@/features/operations/api";
import type { AmendQuote } from "@/features/new-booking/api";

const periods: PricePeriod[] = [
  {
    key: "r1",
    hotel: "H",
    checkIn: "2026-11-26",
    checkOut: "2026-11-30",
    nights: 4,
    currency: "EGP",
    isNew: false,
    rooms: [
      { typeId: "dbl", name: "دبل", qty: 33, total: 8000, min: 7200, kept: 0 },
      { typeId: "trp", name: "تربل", qty: 1, total: null, min: null, kept: 0 },
    ],
  },
  {
    key: "new:5",
    hotel: "H",
    checkIn: "2026-11-25",
    checkOut: "2026-11-26",
    nights: 1,
    currency: "EGP",
    isNew: true,
    rooms: [{ typeId: "dbl", name: "دبل", qty: 4, total: 2000, min: 1800, kept: 0 }],
  },
];

describe("rooming sheet pricing", () => {
  it("asks for a price where the period has no selling price", () => {
    const s = pricingState(periods, {});
    expect(s.missing).toEqual(["تربل (2026-11-26 ← 2026-11-30)"]);
    expect(s.totals["r1"]).toEqual({ list: null, sold: null });
    expect(s.totals["new:5"]).toEqual({ list: 8000, sold: 8000 });
  });

  it("prices typed rooms and flags those under the minimum", () => {
    const s = pricingState(periods, { "r1|trp": "2500", "new:5|dbl": "1700" });
    expect(s.missing).toEqual([]);
    expect(s.under).toHaveLength(1);
    expect(s.under[0]).toContain("1800");
    expect(s.totals["r1"]!.sold).toBe(8000 * 33 + 2500 * 4);
    expect(s.totals["new:5"]!.sold).toBe(6800);
  });

  it("reads the typed night prices of one period", () => {
    expect(unitsOf("new:5", { "r1|trp": "2500", "new:5|dbl": "1,700", "new:5|x": "" })).toEqual({
      dbl: 1700,
    });
  });

  it("builds rooms from the stay quote and from the amendment quote", () => {
    const q = { sell: { DBL: { complete: true, total: 2000, min_total: 1800 } } } as unknown as StayQuote;
    expect(
      roomsFromQuote(q, [
        { id: "a", code: "DBL", name: "دبل", qty: 2 },
        { id: "b", code: "TRP", name: "تربل", qty: 1 },
        { id: "c", code: "SGL", name: "سنجل", qty: 0 },
      ]),
    ).toEqual([
      { typeId: "a", name: "دبل", qty: 2, total: 2000, min: 1800, kept: 0 },
      { typeId: "b", name: "تربل", qty: 1, total: null, min: null, kept: 0 },
    ]);
    const a = {
      rooms: {
        DBL: {
          room_type_id: "a",
          name: "دبل",
          qty: 3,
          complete: false,
          total: null,
          min_total: null,
          kept_nights: 2,
          nights: [],
        },
      },
    } as unknown as AmendQuote;
    expect(roomsFromAmend(a)).toEqual([
      { typeId: "a", name: "دبل", qty: 3, total: null, min: null, kept: 2 },
    ]);
  });
});
