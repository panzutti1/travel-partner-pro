import { describe, expect, it } from "vitest";
import { SAMPLE_BOOKING } from "@/features/documents/sample";
import { groupLines, groupMessage, groupRef, groupTotals } from "@/features/documents/model";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const flight: BookingDetail = {
  ...SAMPLE_BOOKING,
  reservation_id: "f",
  kind: "service",
  ref: "R26-00103",
  rooms: [],
  children: { count: 0, sell_total: 0, lines: [] },
  service: {
    kind: "flight",
    title: "طيران القاهرة ← جدة",
    date: "2026-11-20",
    details: {},
    persons: 2,
    guest_names: ["أحمد", "منى"],
    sell: 9000,
    cost: null,
    supplier: null,
  } as unknown as BookingDetail["service"],
  due: 18000,
  paid: 5000,
  outstanding: 13000,
  payments: [],
};

describe("quote / invoice of the whole booking", () => {
  it("lists every service and sums the totals", () => {
    const list = [SAMPLE_BOOKING, flight];
    const lines = groupLines(list);
    expect(lines.at(-1)).toMatchObject({ qty: 2, total: 18000, ref: "R26-00103" });
    expect(lines[0]!.description).toContain("Steigenberger Aldau");
    const [t] = groupTotals(list);
    expect(t).toMatchObject({
      currency: "EGP",
      total: Number(SAMPLE_BOOKING.due) + 18000,
      paid: Number(SAMPLE_BOOKING.paid) + 5000,
    });
    expect(groupRef(list)).toBe("R26-00102 + 1");
    expect(groupMessage("invoice", list, "النيل")).toContain("R26-00102، R26-00103");
  });
  it("keeps currencies apart", () => {
    const usd = { ...flight, ref: "R26-00104", currency: "USD", due: 500, paid: 0 };
    expect(groupTotals([SAMPLE_BOOKING, usd]).map((t) => t.currency)).toEqual(["EGP", "USD"]);
  });
});
