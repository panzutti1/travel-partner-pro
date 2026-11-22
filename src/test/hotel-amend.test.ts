import { describe, expect, it } from "vitest";
import type { BookingDetail } from "@/features/hotel-bookings/api";
import {
  hotelFallback,
  hotelIdentity,
  amendExternalPayload,
  amendPayload,
  hotelFacing,
  isSwitch,
  lineFromDetail,
  paxFromDetail,
  roomNames,
} from "@/features/new-booking/amend";
import type { ExternalHotelLine, HotelLine } from "@/features/new-booking/model";

const DBL = { id: "t-dbl", name: "دبل", code: "DBL", occupancy: 2 };
const TBL = { id: "t-tbl", name: "تربل", code: "TBL", occupancy: 3 };

const contracted = {
  reservation_id: "r1",
  kind: "hotel",
  ref: "R26-1",
  stage: "confirmed",
  hotel: { id: "h1", name: "Nile", phone: "", address: "", cover_path: "" },
  check_in: "2026-12-10",
  check_out: "2026-12-13",
  meal_plan: "BB",
  currency: "EGP",
  due: 15600,
  paid: 0,
  customer: { id: "c1", name: "Co", code: "C1", phone: "010", mode: "cash" },
  addons: { extras: [{ name: "عشاء", sell: 1200 }], customer_discount: 500 },
  service: null,
  rooms: [
    {
      room_type_id: "t-dbl",
      code: "DBL",
      name: "دبل",
      qty: 2,
      unit_total: 0,
      per_night: 0,
      total: 0,
      guest_names: ["Ahmed + Mona", "Omar"],
      guest_phones: ["0100"],
      guest_notes: ["", ""],
      child_ages: [[6], []],
    },
  ],
} as unknown as BookingDetail;

const external = {
  ...contracted,
  kind: "service",
  service: {
    kind: "hotel",
    title: "Lagoon",
    date: "2026-12-10",
    details: {
      channel: "intermediary",
      hotel_name: "Lagoon",
      city: "الغردقة",
      check_in: "2026-12-10",
      check_out: "2026-12-12",
      meal_plan: "AI",
      room_lines: [{ room: "دبل", qty: 1, cost_night: 700, sell_night: 1000 }],
    },
    persons: 2,
    guest_names: ["Ahmed", "Mona"],
    sell: 2000,
    cost: 1400,
    supplier: { id: "s1", name: "Agent", phone: null },
  },
  rooms: [],
} as unknown as BookingDetail;

describe("a booked hotel in the «إنشاء حجز» card", () => {
  it("puts every traveller back in his room, children with their age", () => {
    const { pax, assign } = paxFromDetail(contracted);
    expect(pax.map((p) => `${p.name}:${p.type}${p.age ? p.age : ""}`)).toEqual([
      "Ahmed:adult",
      "Mona:adult",
      "طفل:child6",
      "Omar:adult",
    ]);
    expect(pax[0]!.phone).toBe("0100");
    expect(Object.values(assign)).toEqual(["t-dbl#1", "t-dbl#1", "t-dbl#1", "t-dbl#2"]);
  });

  it("loads the hotel's room types with the booked quantities", () => {
    const { pax, assign } = paxFromDetail(contracted);
    const l = lineFromDetail(contracted, [DBL, TBL], assign) as HotelLine;
    expect(l.type).toBe("hotel");
    expect(l.rooms.map((r) => `${r.code}:${r.qty}`)).toEqual(["DBL:2", "TBL:0"]);
    expect(l.addons?.extras[0]).toMatchObject({ name: "عشاء", sell: "1200", cost: "" });
    const withCost = lineFromDetail(
      {
        ...contracted,
        addons_cost: {
          extras: [{ name: "عشاء", cost: 900 }],
          supplier_discount: 300,
          supplier_discount_reason: "عرض الفندق",
        },
      },
      [DBL, TBL],
      assign,
    );
    expect(withCost.addons).toMatchObject({
      customerDiscount: "500",
      supplierDiscount: "300",
      supplierDiscountReason: "عرض الفندق",
    });
    expect(withCost.addons?.extras[0]).toMatchObject({ name: "عشاء", sell: "1200", cost: "900" });
    expect(roomNames(l, pax, "t-dbl", 2)).toEqual(["Ahmed + Mona", "Omar"]);
  });

  it("sends rooms with receivers and children; extras only when changed", () => {
    const { pax, assign } = paxFromDetail(contracted);
    const l = lineFromDetail(contracted, [DBL, TBL], assign) as HotelLine;
    const p = amendPayload({ ...l, checkOut: "2026-12-14", sold: "21000" }, pax, false);
    expect(p).toMatchObject({ check_in: "2026-12-10", check_out: "2026-12-14", sell_total: 21000 });
    expect(p.rooms).toEqual([
      {
        room_type_id: "t-dbl",
        qty: 2,
        guest_names: ["Ahmed + Mona", "Omar"],
        guest_phones: ["0100", ""],
        guest_notes: ["", ""],
        children: [[6], []],
      },
    ]);
    expect("addons" in p).toBe(false);
    const noted = amendPayload(
      {
        ...l,
        roomInfo: { ...l.roomInfo, "t-dbl#2": { ...l.roomInfo!["t-dbl#2"]!, notes: "سرير إضافي" } },
      },
      pax,
      false,
    );
    expect(noted.rooms[0]!.guest_notes).toEqual(["", "سرير إضافي"]);
    expect("addons" in amendPayload(l, pax, true)).toBe(true);
  });

  it("knows what the hotel sees and when it is another hotel", () => {
    const { assign } = paxFromDetail(contracted);
    const l = lineFromDetail(contracted, [DBL, TBL], assign) as HotelLine;
    expect(hotelFacing(contracted, l)).toBe(false);
    expect(hotelFacing(contracted, { ...l, sold: "20000" })).toBe(false);
    expect(hotelFacing(contracted, { ...l, checkOut: "2026-12-14" })).toBe(true);
    expect(
      hotelFacing(contracted, {
        ...l,
        rooms: l.rooms.map((r) => ({ ...r, qty: r.code === "TBL" ? 1 : r.qty })),
      }),
    ).toBe(true);
    expect(isSwitch(contracted, l)).toBe(false);
    expect(isSwitch(contracted, { ...l, hotelId: "h2" })).toBe(true);
  });

  it("outside hotel: typed night prices, same company = same booking", () => {
    const l = lineFromDetail(external, [], {}) as ExternalHotelLine;
    expect(l).toMatchObject({
      type: "external_hotel",
      channel: "intermediary",
      supplierId: "s1",
      meal: "AI",
    });
    expect(l.rooms[0]).toMatchObject({ room: "دبل", qty: 1, cost: "700", sell: "1000" });
    expect(isSwitch(external, l)).toBe(false);
    expect(isSwitch(external, { ...l, supplierId: "s2" })).toBe(true);
    expect(amendExternalPayload({ ...l, checkOut: "2026-12-13" }, false)).toEqual({
      check_in: "2026-12-10",
      check_out: "2026-12-13",
      meal_plan: "AI",
      room_lines: [{ room: "دبل", qty: 1, cost_night: 700, sell_night: 1000 }],
      weekend_days: [4, 5],
    });
  });
});

describe("outside hotels stack by hotel", () => {
  const ext = (id: string, hotel: string, ci: string, sup = "s1") =>
    ({
      reservation_id: id,
      kind: "service",
      stage: "confirmed",
      check_in: ci,
      hotel: null,
      service: {
        kind: "hotel",
        supplier: { id: sup },
        details: { channel: "intermediary", hotel_name: hotel },
      },
    }) as never;
  it("same company + same hotel name is one hotel; another name or company is another", () => {
    expect(hotelIdentity(ext("a", "Mountain View", "2026-12-01"))).toBe(
      hotelIdentity(ext("b", " mountain view ", "2026-12-03")),
    );
    expect(hotelIdentity(ext("a", "Mountain View", "2026-12-01"))).not.toBe(
      hotelIdentity(ext("c", "Other", "2026-12-01")),
    );
    expect(hotelIdentity(ext("a", "Mountain View", "2026-12-01"))).not.toBe(
      hotelIdentity(ext("d", "Mountain View", "2026-12-01", "s2")),
    );
  });
});

describe("فندق مش في كتالوج البيع", () => {
  it("بيتبني من الحجز نفسه عشان الكارت يفتح عليه بدل بحث الفنادق", () => {
    const h = hotelFallback([contracted]);
    expect(h).toMatchObject({ id: "h1", name: "Nile" });
    expect(h?.room_types).toEqual([{ id: "t-dbl", code: "DBL", name: "دبل", occupancy: 2 }]);
    expect(h?.offers).toEqual([{ meal_plan: "BB", currency: "EGP" }]);
    expect(hotelFallback([{ ...contracted, kind: "service" } as never])).toBeNull();
  });
});
