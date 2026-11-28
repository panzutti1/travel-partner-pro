import { describe, expect, it } from "vitest";
import { deferBelowHotels, emptyAddons, type HotelLine } from "@/features/new-booking/model";

// A new contracted-hotel booking whose discount is under the minimum is booked at the full price and the
// discount goes to the GM afterwards (owner 2026-11-28: «يتسجل بالسعر الكامل لحد ما المدير يوافق»).
const line = (discount: string) =>
  ({
    key: 1,
    type: "hotel",
    hotelId: "h",
    checkIn: "2026-12-01",
    checkOut: "2026-12-03",
    rooms: [{ id: "t", qty: 1 }],
    quoted: { ready: true, total: 5000, min: 4800 },
    assign: {},
    roomMode: "each",
    roomInfo: {},
    addons: { ...emptyAddons(), customerDiscount: discount, customerDiscountReason: "عميل دايم" },
    sold: "",
  }) as unknown as HotelLine;

describe("deferBelowHotels", () => {
  it("sends the hotel at the full price and keeps the discount for the GM", () => {
    const { send, deferred } = deferBelowHotels([line("500")], []);
    expect(deferred).toHaveLength(1);
    expect(deferred[0]!.index).toBe(0);
    expect(deferred[0]!.addons?.customer_discount).toBe(500);
    expect((send[0] as HotelLine).addons?.customerDiscount).toBe("");
  });
  it("leaves a discount above the minimum alone", () => {
    const l = line("100");
    const { send, deferred } = deferBelowHotels([l], []);
    expect(deferred).toHaveLength(0);
    expect(send[0]).toBe(l);
  });
});
