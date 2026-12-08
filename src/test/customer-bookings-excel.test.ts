import { describe, expect, it } from "vitest";
import { customerBookingRows } from "@/features/customers/bookings-excel";
import type { CustomerProfile } from "@/features/customers/model";

type B = CustomerProfile["bookings"][number];
const line = (o: Partial<B>): B => ({
  reservation_id: "r1",
  ref: "R26-00001",
  group_id: null,
  kind: "hotel",
  title: "فندق",
  guest: "أحمد",
  start: "2026-12-10",
  end: "2026-12-13",
  stage: "confirmed",
  cancelled: false,
  currency: "EGP",
  due: 1000,
  paid: 400,
  owes: 600,
  due_date: null,
  pay_way: "",
  created_at: "2026-12-01T10:00:00Z",
  by: "سارة",
  owner: null,
  ...o,
});

describe("customer bookings Excel (owner 2026-12-08)", () => {
  it("adds up a booking's lines, counts nights and sorts by start", () => {
    const rows = customerBookingRows({
      bookings: [
        line({ reservation_id: "r2", ref: "R26-00002", start: "2026-12-01", end: "2026-12-02" }),
        line({}),
        line({ due: 500, paid: 500, owes: 0, start: "2026-12-13", end: "2026-12-15" }),
      ],
    });
    expect(rows.map((r) => r.ref)).toEqual(["R26-00002", "R26-00001"]);
    const r1 = rows[1]!;
    expect([r1.price, r1.paid, r1.remaining]).toEqual([1500, 900, 600]);
    expect([r1.start, r1.end, r1.nights]).toEqual(["2026-12-10", "2026-12-15", 5]);
    expect(r1.kind).toBe("فنادق");
  });

  it("marks a cancelled booking", () => {
    const [r] = customerBookingRows({ bookings: [line({ cancelled: true })] });
    expect(r!.status).toBe("ملغى");
  });
});
