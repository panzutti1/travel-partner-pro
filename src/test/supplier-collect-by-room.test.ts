import { describe, expect, it } from "vitest";
import type { MarksPreview } from "@/features/manifest/api";
import { hotelToAsk, needsConfirm, readHotelPaid } from "@/features/manifest/marks";

const base: MarksPreview = {
  currency: "EGP",
  paid: 0,
  used: 0,
  left: 0,
  blocked: 0,
  rooms: [
    {
      room_type_id: "d",
      unit_idx: 0,
      name: "دبل",
      guest: "",
      required: 0,
      taken: 0,
      short: 0,
      eligible: true,
      coverage: "confirmed",
    },
  ],
};

describe("paid at the hotel, room by room", () => {
  it("asks while part of the booking is agreed at the hotel and not recorded", () => {
    const pv = { ...base, hotel_left: 24000, hotel_share: 14000, can_record: true };
    expect(needsConfirm(pv)).toBe(true);
    expect(hotelToAsk(pv)).toBe(24000);
  });
  it("stops asking once the agreed part is recorded", () => {
    const pv = { ...base, hotel_left: 0, hotel_share: 0, can_record: true };
    expect(needsConfirm(pv)).toBe(false);
    expect(hotelToAsk(pv)).toBe(0);
  });
  it("only shows it to someone who may not record it", () => {
    const pv = { ...base, hotel_left: 10000, can_record: false };
    expect(needsConfirm(pv)).toBe(true);
    expect(hotelToAsk(pv)).toBe(0);
  });
  it("reads the amount typed", () => {
    expect(readHotelPaid("14,000")).toBe(14000);
    expect(readHotelPaid("١٤٠٠٠")).toBe(14000);
    expect(readHotelPaid("0")).toBeNull();
    expect(readHotelPaid("abc")).toBeNull();
  });
});
