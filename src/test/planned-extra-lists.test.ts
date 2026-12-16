// The planned extra on the lists (owner 2026-12-16: «حجز 10,000 وعملت إنه يدفع 14,000 … المتبقي يبقى 14,000»):
// «كل الحجوزات», كشف الوصول / التسكين and the sheet sent to the supplier show it with what is left.
import { describe, expect, it } from "vitest";
import { leftWithExtra } from "@/features/hotel-bookings/sheet";
import {
  atHotelLeft,
  extraLeft,
  leftAll,
  restWayText,
  type ManifestRow,
} from "@/features/manifest/model";

const row = (o: Partial<ManifestRow>): ManifestRow =>
  ({
    currency: "EGP",
    due: 10000,
    paid: 0,
    outstanding: 10000,
    at_hotel: 0,
    at_hotel_recorded: false,
    on_arrival: 0,
    pay_way: "transfer",
    extra: 0,
    extra_way: null,
    ...o,
  }) as ManifestRow;

describe("planned extra on the lists", () => {
  it("«المتبقي» = what is left + the extra, not when he already paid more", () => {
    expect(leftWithExtra({ outstanding: 10000, extra: 4000 })).toBe(14000);
    expect(leftWithExtra({ outstanding: 0, extra: 4000 })).toBe(4000);
    expect(leftWithExtra({ outstanding: -50, extra: 4000 })).toBe(-50);
    expect(leftWithExtra({ outstanding: 300 })).toBe(300);
  });

  it("manifest: the whole amount, split by way", () => {
    const r = row({ extra: 4000, extra_way: "transfer" });
    expect(leftAll(r)).toBe(14000);
    expect(extraLeft(r)).toBe(4000);
    expect(restWayText(r)).toBe("تحويل بنكي");
    const mixed = row({ at_hotel: 10000, extra: 4000, extra_way: "transfer" });
    expect(restWayText(mixed)).toContain("في الفندق");
    expect(restWayText(mixed)).toContain("تحويل بنكي");
  });

  it("the supplier's sheet shows the extra collected there", () => {
    expect(atHotelLeft(row({ at_hotel: 10000, extra: 4000, extra_way: "hotel" }))).toBe(14000);
    expect(atHotelLeft(row({ at_hotel: 10000, extra: 4000, extra_way: "transfer" }))).toBe(10000);
    expect(atHotelLeft(row({ at_hotel: 0, extra: 4000, extra_way: "hotel" }))).toBe(4000);
  });
});
