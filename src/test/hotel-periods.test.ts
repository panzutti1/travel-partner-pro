// Several periods of the same hotel in one booking (owner 2026-11-19): one rooming sheet for the whole
// booking with each room's dates, a «فترة تانية» line in «إنشاء حجز», and the dates on the invoice.
import { describe, expect, it } from "vitest";
import type { BookingDetail, DetailRoom } from "@/features/hotel-bookings/api";
import {
  groupKey,
  groupViews,
  hotelSourceKey,
  matchDraftPeriods,
  planImport,
  samePeriodsWaiting,
  splitGroupRows,
  translateDraftRows,
  type ParsedRow,
} from "@/features/hotel-bookings/rooming";
import { applyDraftSheet, draftGroupViews, sameHotelLine } from "@/features/new-booking/model";
import { buildGroupSheet, readRoomingSheet } from "@/features/hotel-bookings/rooming-excel";
import { groupLines } from "@/features/documents/model";
import { emptyExternal, emptyHotel, nextPeriod } from "@/features/new-booking/HotelLineCard";

const DBL = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const room = (qty: number, names: string[] = []): DetailRoom =>
  ({
    room_type_id: DBL,
    code: "DBL",
    name: "دبل",
    qty,
    unit_total: 3000,
    per_night: 1000,
    total: 3000 * qty,
    guest_names: names,
  }) as DetailRoom;
const period = (id: string, ref: string, ci: string, co: string, n: number, qty: number) =>
  ({
    reservation_id: id,
    ref,
    kind: "hotel",
    stage: "confirmed",
    currency: "EGP",
    due: 3000 * qty,
    customer: { id: "c", name: "شركة النيل", code: "CU-1", phone: null, mode: "cash" },
    hotel: { id: "h", name: "Moaz Resort", phone: "", address: "", cover_path: "" },
    check_in: ci,
    check_out: co,
    nights: n,
    meal_plan: "HB",
    hotel_confirmation_no: "",
    rooms: [room(qty)],
    payments: [],
  }) as unknown as BookingDetail;
const p1 = period(A, "R26-00700", "2026-12-03", "2026-12-06", 3, 1);
const p2 = period(B, "R26-00701", "2026-12-04", "2026-12-06", 2, 2);

describe("one rooming sheet for every period", () => {
  it("lists hotel periods by date and skips cancelled ones", () => {
    const cancelled = { ...p1, reservation_id: "c", stage: "cancelled" } as BookingDetail;
    expect(groupViews([p2, undefined, cancelled, p1]).map((v) => v.ref)).toEqual([
      "R26-00700",
      "R26-00701",
    ]);
  });

  it("splits rows by period and drops rows without a period key", () => {
    const rows: ParsedRow[] = [
      { row: 10, key: groupKey(A, `${DBL}#1`), type: "", name: "أحمد", phone: "", notes: "" },
      { row: 11, key: groupKey(B, `${DBL}#2`), type: "", name: "منى", phone: "", notes: "" },
      { row: 12, key: "", type: "", name: "زيادة", phone: "", notes: "" },
    ];
    const by = splitGroupRows(rows);
    expect([...by.keys()]).toEqual([A, B]);
    expect(by.get(B)![0]!.key).toBe(`${DBL}#2`);
  });

  it("round-trips: every room with its dates, read back per period", async () => {
    const wb = await buildGroupSheet(groupViews([p1, p2]));
    const ws = wb.getWorksheet("Rooming List")!;
    const head =
      [...Array(20).keys()].find((r) => ws.getCell(r + 1, 6).value === "اسم المستلم")! + 1;
    expect(ws.getCell(head, 2).value).toBe("الفترة");
    expect(String(ws.getCell(head + 1, 2).value)).toContain("1)");
    expect(String(ws.getCell(head + 2, 2).value)).toContain("2)");
    expect(ws.getCell(head + 4, 1).value).toBeNull(); // 3 rooms, no extra rows
    ws.getCell(head + 1, 6).value = "أحمد سمير";
    ws.getCell(head + 2, 6).value = "منى علي";
    const read = await readRoomingSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    expect(read.group).toEqual([A, B]);
    expect(read.reservationId).toBeNull();
    const by = splitGroupRows(read.rows);
    const a = planImport(p1.rooms, by.get(A)!);
    const b = planImport(p2.rooms, by.get(B)!);
    expect(a.ok && b.ok).toBe(true);
    expect(a.lines[0]!.names).toEqual(["أحمد سمير"]);
    expect(b.lines[0]!.names).toEqual(["منى علي", ""]);
  });
});

describe("«ضيف فترة تانية لنفس الفندق»", () => {
  it("contracted: same hotel, meal, currency and room types (one each)", () => {
    const l = {
      ...emptyHotel(1, "2026-12-03", "2026-12-06"),
      hotelId: "h",
      meal: "HB",
      currency: "USD",
      rooms: [{ id: DBL, name: "دبل", code: "DBL", occupancy: 2, qty: 3 }],
      sold: "9000",
    };
    const n = nextPeriod(l, 2);
    expect(n).toMatchObject({
      key: 2,
      type: "hotel",
      hotelId: "h",
      meal: "HB",
      currency: "USD",
      sold: "",
    });
    expect(n.type === "hotel" && n.rooms[0]!.qty).toBe(1);
  });

  it("outside: same hotel, channel, company and night prices", () => {
    const l = {
      ...emptyExternal(1, { meal: "BB" }),
      channel: "intermediary" as const,
      hotelName: "Sea View",
      supplierId: "s",
      rooms: [{ key: 9, room: "دبل", qty: 2, cost: "800", sell: "1000", children: [[5], []] }],
    };
    const n = nextPeriod(l, 2);
    expect(n).toMatchObject({
      type: "external_hotel",
      channel: "intermediary",
      hotelName: "Sea View",
      supplierId: "s",
    });
    expect(n.type === "external_hotel" && n.rooms[0]).toMatchObject({
      room: "دبل",
      qty: 1,
      cost: "800",
      sell: "1000",
    });
    expect(n.type === "external_hotel" && n.rooms[0]!.children).toBeUndefined();
  });
});

describe("invoice of a booking with two periods", () => {
  it("each hotel line carries its dates; one period keeps the old detail", () => {
    const two = groupLines([p1, p2]);
    expect(two[0]!.detail).toMatch(/^من .+ لـ .+ · 3 ليالي/);
    expect(two[1]!.detail).toMatch(/^من .+ · 2 ليالي/);
    expect(groupLines([p1])[0]!.detail).toMatch(/^3 ليالي/);
  });
});

describe("one sheet made in «إنشاء حجز» before booking", () => {
  const dbl = { id: DBL, name: "دبل", code: "DBL", occupancy: 2, qty: 1 };
  const l1 = {
    ...emptyHotel(5, "2026-12-03", "2026-12-06"),
    hotelId: "h",
    meal: "HB",
    rooms: [dbl],
  };
  const l2 = {
    ...emptyHotel(6, "2026-12-04", "2026-12-06"),
    hotelId: "h",
    meal: "HB",
    rooms: [{ ...dbl, qty: 2 }],
  };
  const ext = {
    ...emptyExternal(7, { checkIn: "2026-12-06", checkOut: "2026-12-08" }),
    hotelName: "Sea View",
    rooms: [{ key: 1, room: "تربل", qty: 1, cost: "1", sell: "2" }],
  };
  const name = () => "Moaz Resort";

  it("one period per hotel line with its dates; reads back into each contracted line", async () => {
    const views = draftGroupViews(
      [l2, ext, l1],
      [],
      name,
      "شركة النيل",
    ) as unknown as BookingDetail[];
    expect(views.map((v) => v.reservation_id)).toEqual(["L5", "L6", "L7"]);
    const wb = await buildGroupSheet(views, true);
    const ws = wb.getWorksheet("Rooming List")!;
    const head =
      [...Array(20).keys()].find((r) => ws.getCell(r + 1, 6).value === "اسم المستلم")! + 1;
    ws.getCell(head + 2, 6).value = "منى علي"; // L6 room 1
    ws.getCell(head + 4, 6).value = "كريم"; // outside hotel
    const read = await readRoomingSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    expect(read.periods!.map((p) => [p.id, p.check_in])).toEqual([
      ["L5", "2026-12-03"],
      ["L6", "2026-12-04"],
      ["L7", "2026-12-06"],
    ]);
    const by = splitGroupRows(read.rows);
    const res = applyDraftSheet([l1, l2, ext], by);
    expect(res.filled).toBe(1);
    expect(res.outside).toBe(1);
    const got = res.lines[1]!;
    expect(got.type === "hotel" && got.roomInfo?.[`${DBL}#1`]?.name).toBe("منى علي");

    // the same sheet after booking: periods found by hotel + dates; outside rooms by position
    const ext1 = {
      ...period(
        "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        "R26-00702",
        "2026-12-06",
        "2026-12-08",
        2,
        1,
      ),
      hotel: { id: "", name: "Sea View" },
      rooms: [
        {
          ...room(1),
          room_type_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          name: "تربل",
          code: "",
        },
      ],
    } as unknown as BookingDetail;
    const match = matchDraftPeriods(read.periods!, [p1, p2, ext1]);
    expect(match.get("L6")!.reservation_id).toBe(B);
    const rows = translateDraftRows(by.get("L7")!, ext1);
    expect(planImport(ext1.rooms, rows).lines[0]!.names).toEqual(["كريم"]);
  });

  it("one supplier confirmation covers every period of the same hotel", () => {
    expect(sameHotelLine(l1, l2)).toBe(true);
    expect(sameHotelLine(l1, ext)).toBe(false);
    const waiting = { ...p2, stage: "hotel_confirmation" } as BookingDetail;
    expect(hotelSourceKey(p1)).toBe("h:h");
    expect(samePeriodsWaiting(p1, [p1, waiting, p2]).map((x) => x.ref)).toEqual(["R26-00701"]);
  });
});
