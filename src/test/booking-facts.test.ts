import { describe, expect, it } from "vitest";
import { lineFacts } from "@/features/new-booking/facts";
import {
  newPax,
  type ExternalHotelLine,
  type HotelLine,
  type ServiceLine,
} from "@/features/new-booking/model";

const pax = [newPax({ name: "منى" }), newPax({ name: "أحمد" })];

describe("«ملخص الحجز» facts", () => {
  it("a contracted hotel: name, nights, rooms, meal, people", () => {
    const l: HotelLine = {
      key: 1,
      type: "hotel",
      hotelId: "h1",
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
      meal: "AI",
      currency: "EGP",
      rooms: [{ id: "r", name: "دبل", code: "DBL", occupancy: 2, qty: 2 }],
      assign: { [pax[0]!.key]: "r#1", [pax[1]!.key]: "r#1" },
      sold: "",
      quoted: { total: 9000, min: null, ready: true },
    };
    const f = lineFacts(l, pax, "ستيجنبرجر الداو");
    expect(f.title).toBe("ستيجنبرجر الداو");
    expect(f.rows.join(" | ")).toMatch(/3 ليالي/);
    expect(f.rows.join(" | ")).toContain("2 × دبل · شامل كليًا");
    expect(f.rows.join(" | ")).toContain("2 أفراد");
  });
  it("an outside hotel shows its typed name and extras", () => {
    const l: ExternalHotelLine = {
      key: 2,
      type: "external_hotel",
      channel: "intermediary",
      hotelId: "",
      hotelName: "لاجونا",
      city: "الغردقة",
      address: "",
      checkIn: "2026-12-01",
      checkOut: "2026-12-02",
      meal: "BB",
      rooms: [{ key: 1, room: "تربل", qty: 1, cost: "1", sell: "2" }],
      supplierId: "s",
      currency: "EGP",
      pax: null,
      addons: {
        extras: [{ key: 1, name: "عشاء", cost: "1", sell: "2" }],
        customerDiscount: "",
        supplierDiscount: "",
      },
    };
    const f = lineFacts(l, pax);
    expect(f.rows).toContain("1 تربل · إفطار");
    expect(f.rows.join(" | ")).toMatch(/ليلة/);
    expect(f.rows).toContain("إضافات: عشاء");
  });
  it("a round-trip flight: route, both legs, tickets", () => {
    const l: ServiceLine = {
      key: 3,
      type: "service",
      kind: "flight",
      source: "manual",
      offerId: "",
      supplierId: "s",
      title: "",
      date: "2026-12-01",
      currency: "EGP",
      cost: "",
      sell: "",
      details: {
        from: "CAI",
        to: "JED",
        trip: "round",
        airline: "مصر للطيران",
        flight_no: "MS643",
        time: "10:00",
        return_date: "2026-12-10",
        return_flight_no: "MS644",
      },
      pax: null,
      seatNames: ["منى", "أحمد"],
      offer: null,
    };
    const f = lineFacts(l, pax);
    expect(f.title).toBe("CAI ← JED");
    expect(f.rows[0]).toBe("ذهاب وعودة");
    expect(f.rows.some((r) => r.includes("MS643"))).toBe(true);
    expect(f.rows.some((r) => r.startsWith("عودة") && r.includes("MS644"))).toBe(true);
    expect(f.rows).toContain("2 تذاكر");
  });
});
