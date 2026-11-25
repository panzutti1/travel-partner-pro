import { describe, expect, it } from "vitest";
import { detail } from "./statement-fixture";
import {
  countsText,
  countText,
  customerBookings,
  customerFileName,
  customerMoney,
  dmy,
  bookingWays,
  shortWay,
  period,
  split,
} from "@/features/statements/customer-sheet";
import type { StatementDetail } from "@/features/statements/api";

const d: StatementDetail = {
  ...detail,
  bookings: [
    {
      ...detail.bookings[0]!,
      ref: "R1",
      amount: 15800,
      paid: 7900,
      customer_due_date: "2026-11-19",
      lines: [
        {
          kind: "stay",
          title: "رواية",
          date: "2026-11-19",
          check_in: "2026-11-19",
          check_out: "2026-11-21",
          nights: 2,
          meal_plan: "AI",
          status: "confirmed",
          confirmation: "HC-1",
          total: 15800,
          rooms: [{ type: "دبل", code: "DBL", qty: 2, names: ["خالد", ""], total: 16400 }],
          addons: { extras: [], customer_discount: 600 },
        },
      ],
    },
    {
      ...detail.bookings[1]!,
      ref: "R2",
      amount: 24300,
      paid: 0,
      lead_guest: "معاذ",
      lines: [
        {
          kind: "extra",
          title: "فندق رواية — الغردقة",
          service_kind: "hotel",
          date: "2026-11-25",
          persons: 2,
          names: ["معاذ"],
          status: "confirmed",
          confirmation: null,
          total: 24300,
          details: {
            hotel_name: "رواية",
            city: "الغردقة",
            check_in: "2026-11-25",
            check_out: "2026-11-28",
            nights: 3,
            external: true,
            room_lines: [{ qty: 1, room: "دبل", sell_night: 8100 }],
          },
        },
      ],
    },
  ],
};

describe("customer Excel statement", () => {
  it("one row per room, extras / discount rows, paid split, columns add up", () => {
    const [a, b] = customerBookings(d);
    expect(a!.rows.map((r) => [r.name, r.roomType, r.rooms, r.total])).toEqual([
      ["خالد", "دبل", 1, 8200],
      ["", "دبل", 1, 8200],
      ["", "", null, -600],
    ]);
    expect(a!.rows.map((r) => r.paid)).toEqual([3950, 3950, 0]);
    for (const r of a!.rows) expect(r.remaining).toBeCloseTo(r.total - r.paid);
    // an outside hotel reads like any hotel: no «خارجي», its own name + city, its dates
    expect(b!.rows[0]).toMatchObject({
      service: "فندق",
      title: "رواية — الغردقة",
      checkIn: "2026-11-25",
      checkOut: "2026-11-28",
      nights: 3,
      total: 24300,
    });
  });

  it("how it was paid: the way and the day only", () => {
    expect(bookingWays(detail.bookings[0]!, detail)).toEqual([
      { way: "تحويل بنكي", date: "2026-10-25", amount: 20000, refund: false },
    ]);
    const m = detail.moves[0]!;
    expect(shortWay({ ...m, method_kind: "cash" }, true)).toBe("نقدًا بخزينة الشركة");
    expect(shortWay({ ...m, kind: "direct_payment" }, true)).toBe("سداد في الفندق");
    expect(shortWay({ ...m, kind: "direct_payment" }, false)).toBe("سداد لدى مقدم الخدمة");
    expect(shortWay({ ...m, method: "خصم من المدير العام" }, true)).toBe("خصم على الحساب");
    expect(shortWay({ ...m, direction: "out" }, true)).toBe("استرداد — تحويل بنكي");
    const [a] = customerBookings(d);
    expect(a!.due).toBe("2026-11-19");
  });

  it("split keeps cents and the total", () => {
    expect(split(100, [1, 1, 1])).toEqual([33.33, 33.33, 33.34]);
    expect(split(10, [5, -1, 5])).toEqual([5, 0, 5]);
  });

  it("file named after the customer and the period", () => {
    expect(dmy("2026-11-20")).toBe("20/11/2026");
    expect(period(d, "2026-11-20").to).toBe("2026-11-20");
    expect(
      customerFileName({ ...d, from: "2026-11-01", to: "2026-11-20" }, "2026-11-20", "xlsx"),
    ).toBe("شركة النيل للسياحة - كشف حساب Statement - من 01-11-2026 إلى 20-11-2026.xlsx");
  });

  it("money sheet: confirmed money only, business words, nothing internal", () => {
    const pend = { ...detail.moves[0]!, id: "p", ref: "RC-P", check: "pending" as const };
    const disc = {
      ...detail.moves[0]!,
      id: "g",
      ref: "RC-G",
      method: "خصم من المدير العام",
      account: "حساب المقاصة الداخلي (EGP)",
      transfer_ref: "",
      notes: "عميل مهم",
    };
    const rows = customerMoney({ ...detail, moves: [...detail.moves, pend, disc] });
    expect(rows.map((r) => [r.ref, r.doc, r.move, r.account])).toEqual([
      ["RC26-00040", "سند قبض", "سداد", "بنك CIB"],
      ["CR26-00003", "سند صرف", "استرداد", "بنك CIB"],
      ["RC-G", "إشعار خصم", "خصم", ""],
    ]);
    expect(rows[2]!.way).toBe("خصم على الحساب");
  });
});

describe("counts per service kind (owner 2026-11-25: النقل بعدد الكراسي مش غرف)", () => {
  it("transport counts seats, hotels count rooms", () => {
    const t: StatementDetail = {
      ...d,
      bookings: [
        d.bookings[0]!,
        {
          ...detail.bookings[0]!,
          ref: "R9",
          amount: 1000,
          paid: 0,
          lines: [
            {
              kind: "extra",
              title: "القاهرة ← الغردقة",
              service_kind: "transport",
              date: "2026-11-26",
              persons: 4,
              names: ["أ", "ب", "ج", "د"],
              status: "confirmed",
              confirmation: null,
              total: 1000,
              qty: 1,
              details: { seats: "4", trip: "one_way" },
            },
          ],
        },
      ],
    };
    const books = customerBookings(t);
    const bus = books[1]!.rows[0]!;
    expect(bus.rooms).toBe(4);
    expect(bus.countWord).toBe("كرسي");
    expect(bus.roomType).toBe("ذهاب فقط");
    expect(countText(bus.rooms, bus.countWord)).toBe("4 كراسي");
    expect(countsText(books.flatMap((b) => b.rows))).toBe("2 غرفة · 4 كراسي");
  });
});
