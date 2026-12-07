import { describe, expect, it } from "vitest";
import { supplierBookingRows, stayOf } from "@/features/suppliers/bookings-excel";
import type { StatementBooking, StatementDetail } from "@/features/statements/api";
import type { SupplierProfile } from "@/features/suppliers/model";

// Rowaya's bookings on 2026-12-07 (owner: «نزّل كل الحجوزات Excel»)
const stmt = (
  id: string,
  ref: string,
  ci: string,
  co: string,
  rooms: { room: string; qty: number }[],
) =>
  ({
    id,
    ref,
    date: ci,
    status: "confirmed",
    stage: "confirmed",
    customer: null,
    lead_guest: "",
    created_at: "",
    amount: 0,
    paid: 0,
    lines: [
      {
        kind: "extra",
        title: "فندق روايه ان الغردقه — الغردقة",
        service_kind: "hotel",
        date: ci,
        persons: 2,
        names: null,
        status: "confirmed",
        confirmation: null,
        details: { check_in: ci, check_out: co, nights: 3, meal_plan: "AI", room_lines: rooms },
      },
    ],
  }) as unknown as StatementBooking;

const bk = (id: string, ref: string, sell: number, cost: number, us: number, sup: number) => ({
  reservation_id: id,
  ref,
  kind: "service",
  title: "فندق روايه ان الغردقه — الغردقة",
  customer: "عميل",
  guest: "نزيل",
  start: "2026-12-04",
  end: "2026-12-07",
  stage: "confirmed",
  cancelled: false,
  currency: "EGP",
  sell,
  cost,
  paid: 0,
  paid_us: us,
  collected_at_supplier: sup,
});

describe("supplier bookings Excel rows", () => {
  it("reads the stay: dates, nights, room types and rooms", () => {
    const s = stayOf(
      stmt("a", "R1", "2026-12-04", "2026-12-07", [
        { room: "دبل", qty: 2 },
        { room: "سنجل", qty: 1 },
      ]),
    );
    expect(s).toMatchObject({
      checkIn: "2026-12-04",
      checkOut: "2026-12-07",
      nights: 3,
      rooms: 3,
      meals: "AI",
    });
    expect(s.roomTypes).toBe("دبل × 2، سنجل");
  });
  it("one row per booking with paid with us / at the supplier and what is left", () => {
    const p = {
      bookings: [
        bk("a", "R26-00017", 18600, 18000, 3150, 15450),
        { ...bk("b", "R26-00029", 18600, 18000, 0, 21000), start: "2026-12-07" },
        { ...bk("c", "R26-00027", 27600, 27000, 20000, 0), start: "2026-12-21" },
      ],
    } as unknown as Pick<SupplierProfile, "bookings">;
    const d = {
      bookings: [stmt("a", "R26-00017", "2026-12-04", "2026-12-07", [{ room: "دبل", qty: 1 }])],
    } as unknown as StatementDetail;
    const rows = supplierBookingRows(p, [d]);
    expect(rows.map((r) => r.ref)).toEqual(["R26-00017", "R26-00029", "R26-00027"]);
    expect(rows[0]).toMatchObject({
      roomTypes: "دبل",
      rooms: 1,
      nights: 3,
      profit: 600,
      paidUs: 3150,
      paidSupplier: 15450,
      remaining: 0,
    });
    expect(rows[1]!.remaining).toBe(0); // paid more at the hotel: nothing left
    expect(rows[2]!.remaining).toBe(7600);
  });
});
