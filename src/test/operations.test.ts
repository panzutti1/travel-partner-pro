import { describe, expect, it } from "vitest";
import { childPrice, nights, roomPrice, stayTotal, totalsText } from "@/features/operations/model";
import { dbErrorMessage } from "@/features/master-data/model";

// Figures from the company's Excel (row 3) — the same values the database test asserts.
const sell = { dbl: 7185, tblDiscount: 0, sglFactor: 1.5, childFactor: 0.25, overrides: {} };
const cost = { dbl: 6630, tblDiscount: 20, sglFactor: 1.6, childFactor: 0.25, overrides: {} };

describe("Phase 3 pricing rules (mirror public.stay_room_price)", () => {
  it("derives TBL, SGL and child from the DBL price", () => {
    expect(roomPrice(sell, "TBL")).toBe(10777.5);
    expect(roomPrice(sell, "SGL")).toBe(5388.75);
    expect(childPrice(sell)).toBe(1796.25);
    expect(roomPrice(cost, "TBL")).toBe(9885);
    expect(roomPrice(cost, "SGL")).toBe(5304);
    expect(childPrice(cost)).toBe(1657.5);
  });
  it("uses an explicit override and has no implicit price for other room types", () => {
    expect(roomPrice({ ...sell, overrides: { FAM: 12000, TBL: 9500 } }, "TBL")).toBe(9500);
    expect(roomPrice({ ...sell, overrides: { FAM: 12000 } }, "FAM")).toBe(12000);
    expect(roomPrice(sell, "FAM")).toBeNull();
  });
  it("totals a stay like the database view", () => {
    const n = nights("2026-08-01", "2026-08-04");
    expect(n).toBe(3);
    expect(
      stayTotal({
        nights: n,
        rooms: [{ qty: 1, unit: 10777.5 }],
        children: 1,
        childUnit: 1796.25,
        freeRooms: 0,
        freeUnit: 7185,
        adjustment: 0,
      }),
    ).toBe(37721.25);
    expect(
      stayTotal({
        nights: n,
        rooms: [{ qty: 1, unit: 9885 }],
        children: 1,
        childUnit: 1657.5,
        freeRooms: 0,
        freeUnit: 6630,
        adjustment: 0,
      }),
    ).toBe(34627.5);
    // one free double room-night equivalent is deducted at the DBL price
    expect(
      stayTotal({
        nights: 3,
        rooms: [{ qty: 2, unit: 7185 }],
        children: 0,
        childUnit: 0,
        freeRooms: 0.5,
        freeUnit: 7185,
        adjustment: -100,
      }),
    ).toBe(32232.5);
  });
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
