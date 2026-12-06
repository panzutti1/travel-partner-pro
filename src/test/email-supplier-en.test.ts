import { describe, expect, it } from "vitest";
import { roomEn, supplierDetails } from "@/features/email/context";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const outside = {
  reservation_id: "r",
  kind: "service",
  ref: "R26-00005",
  notes: "",
  hotel: { id: "", name: "", phone: "", address: "", cover_path: "" },
  check_in: "2026-12-07",
  check_out: "2026-12-10",
  nights: 3,
  meal_plan: "",
  rooms: [],
  addons: { extras: [{ name: "Gala dinner", sell: 100 }], customer_discount: 0 },
  service: {
    kind: "hotel",
    title: "فندق توليب",
    date: "2026-12-07",
    details: { hotel_name: "Tulip Majestic", city: "السخنة", check_in: "2026-12-07", check_out: "2026-12-10", meal_plan: "AI" },
    persons: 2,
    guest_names: [],
    sell: 0,
    cost: null,
    supplier: { id: "s", name: "x", phone: null },
  },
  ext_rooms: [{ room_type_id: "x", code: "", name: "دبل مطل على البحر", qty: 1, unit_total: 0, per_night: 0, total: 0, guest_names: ["Ahmed Ali"] }],
} as unknown as BookingDetail;

describe("supplier email in English", () => {
  it("translates room words", () => {
    expect(roomEn("دبل مطل على البحر")).toBe("Double Sea view");
    expect(roomEn("تربل")).toBe("Triple");
    expect(roomEn("Deluxe")).toBe("Deluxe");
  });
  it("writes the outside hotel in English", () => {
    const t = supplierDetails(outside, "en");
    expect(t).toContain("Booking no.: R26-00005");
    expect(t).toContain("Hotel: Tulip Majestic");
    expect(t).toContain("Check-in: 7 December 2026");
    expect(t).toContain("Check-out: 10 December 2026");
    expect(t).toContain("Board: All inclusive");
    expect(t).toContain("• 1 × Double Sea view — Ahmed Ali");
    expect(t).toContain("Extras: Gala dinner");
    expect(t).not.toMatch(/الدخول|الخروج|الوجبات|رقم الحجز/);
  });
  it("keeps the Arabic one Arabic", () => {
    expect(supplierDetails(outside, "ar")).toContain("رقم الحجز: R26-00005");
  });
});
