import { describe, expect, it } from "vitest";
import {
  fillFromDouble,
  isoWeekday,
  nightPrice,
  nights,
  stayTotal,
  totalsText,
  childToPrices,
  gridToRooms,
} from "@/features/operations/model";
import { dbErrorMessage } from "@/features/master-data/model";

// Figures from the company's Excel (row 3) — the same values the database test asserts.
describe("fill-from-double helper (company Excel rules)", () => {
  it("derives TBL, SGL and child from the DBL price", () => {
    expect(fillFromDouble(7185, { tblDiscount: 0, sglFactor: 1.5, childFactor: 0.25 })).toEqual({
      TBL: 10777.5,
      SGL: 5388.75,
      child: 1796.25,
    });
    expect(fillFromDouble(6630, { tblDiscount: 20, sglFactor: 1.6, childFactor: 0.25 })).toEqual({
      TBL: 9885,
      SGL: 5304,
      child: 1657.5,
    });
  });
});

describe("nightly price (mirrors ops_private.price_nights)", () => {
  const weekendDays = [4, 5]; // Thursday + Friday
  it("uses ISO weekdays like Postgres isodow", () => {
    expect(isoWeekday("2026-12-03")).toBe(4); // Thursday
    expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
  });
  it("picks a specific-date price, then weekend, then weekday", () => {
    const base = { weekendDays, weekday: 1000, weekend: 1300 };
    expect(nightPrice({ ...base, date: "2026-12-01" })).toBe(1000); // Tuesday
    expect(nightPrice({ ...base, date: "2026-12-03" })).toBe(1300); // Thursday
    expect(nightPrice({ ...base, date: "2026-12-03", datePrice: 2000 })).toBe(2000);
    expect(nightPrice({ ...base, weekend: null, date: "2026-12-04" })).toBe(1000);
    expect(nightPrice({ ...base, weekendDays: [5, 6], date: "2026-12-03" })).toBe(1000);
  });
});

describe("stay totals (mirror reservation_add_stay + reservation_line_totals)", () => {
  it("sums the season totals and deducts free rooms at the double total", () => {
    const n = nights("2026-08-01", "2026-08-04");
    expect(n).toBe(3);
    expect(
      stayTotal({
        nights: n,
        rooms: [{ qty: 1, rateTotal: 32332.5, manualUnit: null }],
        children: 1,
        childRateTotal: 5388.75,
        childManualUnit: null,
        freeRooms: 0,
        dblRateTotal: 21555,
        adjustment: 0,
      }),
    ).toBe(37721.25);
    expect(
      stayTotal({
        nights: 3,
        rooms: [{ qty: 2, rateTotal: 21555, manualUnit: null }],
        children: 0,
        childRateTotal: null,
        childManualUnit: null,
        freeRooms: 0.5,
        dblRateTotal: 21555,
        adjustment: -100,
      }),
    ).toBe(32232.5);
  });
  it("applies a manual price per night to every night", () => {
    expect(
      stayTotal({
        nights: 3,
        rooms: [{ qty: 2, rateTotal: null, manualUnit: 1000.005 }],
        children: 1,
        childRateTotal: null,
        childManualUnit: 100,
        freeRooms: 0,
        dblRateTotal: null,
        adjustment: 0,
      }),
    ).toBe(6300.04);
  });
  it("returns null while a price is missing", () => {
    expect(
      stayTotal({
        nights: 2,
        rooms: [{ qty: 1, rateTotal: null, manualUnit: null }],
        children: 0,
        childRateTotal: null,
        childManualUnit: null,
        freeRooms: 0,
        dblRateTotal: null,
        adjustment: 0,
      }),
    ).toBeNull();
  });
});

describe("room price grid", () => {
  const rooms = [
    { id: "a", code: "DBL", name: "دبل" },
    { id: "b", code: "TBL", name: "تربل" },
    { id: "c", code: "SGL", name: "سنجل" },
  ];
  it("keeps filled rows, treats an empty weekend as the weekday price", () => {
    expect(
      gridToRooms(rooms, {
        DBL: { weekday: "1000", weekend: "1200" },
        TBL: { weekday: "1500", weekend: "" },
        SGL: { weekday: "", weekend: "" },
      }),
    ).toEqual([
      { room_type_id: "a", code: "DBL", weekday: 1000, weekend: 1200 },
      { room_type_id: "b", code: "TBL", weekday: 1500, weekend: null },
    ]);
  });
  it("rejects a weekend price without a weekday price", () => {
    expect(() => gridToRooms(rooms, { DBL: { weekday: "", weekend: "900" } })).toThrow(/DBL/);
  });
});

describe("misc", () => {
  it("never adds different currencies together", () => {
    expect(totalsText({ EGP: 1000, USD: 50 })).toContain("+");
    expect(totalsText({})).toBe("—");
  });
  it("explains overlapping rate periods in Arabic", () => {
    expect(
      dbErrorMessage({
        code: "23P01",
        message: "conflicting key value violates exclusion constraint",
      }),
    ).toMatch(/سعر نشط آخر/);
  });
});
