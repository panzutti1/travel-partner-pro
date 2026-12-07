import { describe, expect, it } from "vitest";
import { memberHotelId, memberKind, travellersOf } from "@/features/new-booking/FollowServices";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const hotel = {
  kind: "hotel",
  hotel: { id: "h1", name: "Aldau", phone: "", address: "", cover_path: "" },
  rooms: [
    { guest_names: ["أحمد سمير + منى علي", ""], guest_phones: ["01001112233"] },
    { guest_names: ["عائلة حسن"], guest_phones: [] },
  ],
  service: null,
} as unknown as BookingDetail;
const flight = {
  kind: "service",
  hotel: null,
  rooms: [],
  service: { kind: "flight", details: {}, guest_names: ["منى علي", "SARA HASSAN"] },
} as unknown as BookingDetail;
const outside = {
  kind: "service",
  hotel: null,
  rooms: [],
  service: { kind: "hotel", details: { hotel_id: "h9" }, guest_names: [] },
} as unknown as BookingDetail;

describe("«متابعة الحجز»", () => {
  it("collects every service's travellers once, phone of the room's first adult", () => {
    const pax = travellersOf([hotel, flight, undefined]);
    expect(pax.map((p) => p.name)).toEqual(["أحمد سمير", "منى علي", "عائلة حسن", "SARA HASSAN"]);
    expect(pax[0]!.phone).toBe("01001112233");
    expect(pax[1]!.phone).toBe("");
  });
  it("an empty booking still gives one traveller row", () => {
    expect(travellersOf([])).toHaveLength(1);
  });
  it("finds the hotel behind a service and its tile", () => {
    expect([memberKind(hotel), memberHotelId(hotel)]).toEqual(["hotel", "h1"]);
    expect([memberKind(flight), memberHotelId(flight)]).toEqual(["flight", ""]);
    expect(memberHotelId(outside)).toBe("h9");
  });
});

describe("«سجّل دفعة» on the booking page", () => {
  it("any amount up to what is owed, any time", async () => {
    const { collectProblem, emptyPay } = await import("@/features/new-booking/payment");
    const cash = (amount: string) => ({
      ...emptyPay(),
      now: true,
      cash: { amount, account: "box", receiver: "أحمد" },
    });
    expect(collectProblem(cash("100"), 5000, "EGP", 0)).toBeNull();
    expect(collectProblem(cash("5000"), 5000, "EGP", 0)).toBeNull();
    // more than what is left (owner 2026-12-07): allowed, the extra becomes the customer's balance
    expect(collectProblem(cash("6000"), 5000, "EGP", 0)).toBeNull();
    expect(collectProblem(cash(""), 5000, "EGP", 0)).toMatch(/أي مبلغ/);
  });
});

describe("overpaid", () => {
  it("is what a payment brings above what is still owed", async () => {
    const { overpaid } = await import("@/features/new-booking/payment");
    expect(overpaid(1200, 1000)).toBe(200);
    expect(overpaid(800, 1000)).toBe(0);
    expect(overpaid(300, 0)).toBe(300);
    expect(overpaid(100, -50)).toBe(100);
  });
});
