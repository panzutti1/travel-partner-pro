import { describe, expect, it } from "vitest";
import { bookedDetails } from "@/features/hotel-bookings/booked";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const base = {
  kind: "hotel",
  service: null,
  hotel: {
    id: "h",
    name: "Steigenberger",
    phone: "0653465400",
    address: "طريق الجونة",
    cover_path: "",
  },
  check_in: "2026-11-20",
  check_out: "2026-11-23",
  nights: 3,
  meal_plan: "HB",
  hotel_confirmation_no: "",
  rooms: [
    { name: "دبل", qty: 2, guest_names: ["أحمد سمير", ""] },
    { name: "تريبل", qty: 1, guest_names: [] },
  ],
  children: { count: 1, sell_total: 0, lines: [] },
} as unknown as BookingDetail;

const label = (b: BookingDetail) =>
  Object.fromEntries(bookedDetails(b).facts.map((f) => [f.label, f.value]));

describe("المحجوز — booking details on every stage", () => {
  it("hotel: dates, nights, meal, rooms with their receivers, missing names counted", () => {
    const x = bookedDetails(base);
    const f = label(base);
    expect(f["الفندق"]).toBe("Steigenberger");
    expect(f["المدة"]).toBe("3 ليالي");
    expect(f["الوجبات"]).toBe("نصف إقامة");
    expect(f["الأطفال"]).toBe("1");
    expect(f["رقم التأكيد"]).toBeUndefined();
    expect(x.rooms).toEqual([
      { label: "2 × دبل", names: ["أحمد سمير"] },
      { label: "1 × تريبل", names: [] },
    ]);
    expect(x.empty).toBe(2);
  });

  it("transport: route, trip, pickup, seats — never prices", () => {
    const b = {
      ...base,
      kind: "service",
      hotel_confirmation_no: "BUS-77",
      service: {
        kind: "transport",
        title: "نقل القاهرة ← دهب",
        date: "2026-11-20",
        details: {
          from: "القاهرة",
          to: "دهب",
          trip: "round",
          return_date: "2026-11-25",
          seats: "4",
          go_place: "ميدان التحرير",
          go_time: "06:30",
          seat_cost: "300",
          seat_sell: "400",
        },
        persons: 4,
        guest_names: ["كريم", "", "", ""],
        sell: 1600,
        cost: 1200,
        supplier: { id: "s", name: "النيل للنقل", phone: "0100" },
      },
    } as unknown as BookingDetail;
    const x = bookedDetails(b);
    const f = label(b);
    expect(f["الخدمة"]).toBe("نقل");
    expect(f["من"]).toBe("القاهرة");
    expect(f["ذهاب / ذهاب وعودة"]).toBe("ذهاب وعودة");
    expect(f["مكان التجمع (ذهاب)"]).toBe("ميدان التحرير");
    expect(f["عدد الكراسي"]).toBe("4");
    expect(f["المورد"]).toBe("النيل للنقل");
    expect(f["رقم التأكيد"]).toBe("BUS-77");
    expect(JSON.stringify(x)).not.toMatch(/300|400|1200/);
    expect(x.names).toEqual(["كريم"]);
    expect(x.empty).toBe(3);
  });
});
