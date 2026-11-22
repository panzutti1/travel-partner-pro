import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import type { BookingDetail, DetailRoom } from "@/features/hotel-bookings/api";
import {
  isGroup,
  planImport,
  readKids,
  retypedExternal,
  roomKey,
  roomingView,
  sheetRooms,
  type ParsedRow,
} from "@/features/hotel-bookings/rooming";
import {
  buildCustomerSheet,
  buildHotelSheet,
  readRoomingSheet,
} from "@/features/hotel-bookings/rooming-excel";

const DBL = "11111111-1111-4111-8111-111111111111";
const SGL = "22222222-2222-4222-8222-222222222222";
const TRP = "33333333-3333-4333-8333-333333333333";
const room = (
  id: string,
  code: string,
  name: string,
  qty: number,
  names: string[] = [],
  unit = 2000,
): DetailRoom => ({
  room_type_id: id,
  code,
  name,
  qty,
  unit_total: unit,
  per_night: unit / 2,
  total: unit * qty,
  guest_names: names,
});
const rooms = [
  room(DBL, "DBL", "دبل", 10, ["أحمد"]),
  room(SGL, "SGL", "سنجل", 20),
  room(TRP, "TRP", "تربل", 10),
];
const row = (n: number, p: Partial<ParsedRow>): ParsedRow => ({
  row: n,
  key: "",
  type: "",
  name: "",
  phone: "",
  notes: "",
  ...p,
});

describe("rooming list model", () => {
  it("children cells: count + ages, blank keeps, mismatches are errors", () => {
    expect(readKids("", "")).toEqual({ kids: null });
    expect(readKids("0", "")).toEqual({ kids: [] });
    expect(readKids("2", "5، 8")).toEqual({ kids: [5, 8] });
    expect(readKids("", "٤ - 7")).toEqual({ kids: [4, 7] });
    expect(readKids("2", "5").error).toBe("اكتب سن كل طفل (2 أطفال)");
    expect(readKids("1", "20").error).toBe("سن الطفل لازم يبقى من 0 لحد 17");
    const withKids = [{ ...room(DBL, "DBL", "دبل", 2), child_ages: [[6]], max_children: 2 }];
    // same children → nothing sent; 3 children in a room for 2 → refused
    const same = planImport(withKids, [
      row(10, { key: roomKey(DBL, 0), name: "أحمد", kidsCount: "1", kidsAges: "6" }),
    ]);
    expect(same.kidsChanged).toBe(0);
    expect(same.lines[0]!.children).toBeUndefined();
    const many = planImport(withKids, [
      row(10, { key: roomKey(DBL, 1), kidsCount: "3", kidsAges: "1 2 3" }),
    ]);
    expect(many.ok).toBe(false);
    expect(many.issues[0]!.message).toContain("تاخد 2 بس");
    // a small booking (2 rooms) uses the sheet too
    expect(isGroup(withKids)).toBe(false);
    expect(sheetRooms(withKids)[0]!.kids).toEqual([6]);
  });

  it("40 rooms is a group, one row per room", () => {
    expect(isGroup(rooms)).toBe(true);
    expect(isGroup([room(DBL, "DBL", "دبل", 10)])).toBe(false);
    const rs = sheetRooms(rooms);
    expect(rs).toHaveLength(40);
    expect(rs[0]).toMatchObject({
      key: roomKey(DBL, 0),
      type: "دبل (DBL)",
      number: 1,
      name: "أحمد",
    });
    expect(rs[39]).toMatchObject({ type: "تربل (TRP)", number: 10 });
  });

  it("keyed rows land on their room even when re-ordered; blanks keep the booking's name", () => {
    const plan = planImport(rooms, [
      row(10, { key: roomKey(SGL, 4), name: "منى", phone: "0100" }),
      row(11, { key: roomKey(DBL, 0), name: "", notes: "دور عالي" }),
      row(12, { key: roomKey(DBL, 1), name: "سارة" }),
    ]);
    expect(plan.ok).toBe(true);
    const dbl = plan.lines.find((l) => l.room_type_id === DBL)!;
    const sgl = plan.lines.find((l) => l.room_type_id === SGL)!;
    expect(dbl.names.slice(0, 2)).toEqual(["أحمد", "سارة"]);
    expect(dbl.notes[0]).toBe("دور عالي");
    expect(sgl.names[4]).toBe("منى");
    expect(sgl.phones[4]).toBe("0100");
    expect(plan.filled).toBe(3);
    expect(plan.changed).toBe(3);
  });

  it("extra rows with a booked type add rooms at the booking price", () => {
    const plan = planImport(rooms, [
      row(60, { type: "دبل (DBL)", name: "ضيف زيادة" }),
      row(61, { type: "دبل", name: "ضيف تاني" }),
      row(62, { type: "", name: "" }),
    ]);
    expect(plan.added).toEqual([{ type: "دبل (DBL)", count: 2, value: 4000 }]);
    expect(plan.lines.find((l) => l.room_type_id === DBL)!.names).toHaveLength(12);
    expect(plan.ok).toBe(true);
  });

  it("an unknown room type blocks saving; a foreign room key is ignored", () => {
    const plan = planImport(rooms, [
      row(60, { type: "سويت", name: "x" }),
      row(61, { key: "99999999-9999-4999-8999-999999999999#1", name: "y" }),
    ]);
    expect(plan.ok).toBe(false);
    expect(plan.issues.map((i) => i.level)).toEqual(["error", "warn"]);
  });
});

const booking = {
  reservation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ref: "R26-00777",
  kind: "hotel",
  stage: "awaiting",
  customer: { id: "c", name: "شركة النيل", code: "CU-1", phone: null, mode: "cash" },
  hotel: { id: "h", name: "Moaz Resort", phone: "", address: "", cover_path: "" },
  check_in: "2026-11-02",
  check_out: "2026-11-05",
  nights: 3,
  meal_plan: "HB",
  hotel_confirmation_no: "",
  rooms,
} as unknown as BookingDetail;

describe("rooming list excel", () => {
  it("round-trips: the customer fills the coloured cells and the sheet reads back", async () => {
    const wb = await buildCustomerSheet(booking);
    const ws = wb.getWorksheet("Rooming List")!;
    expect(ws.views[0]).toMatchObject({ rightToLeft: true });
    expect(ws.getColumn(9).hidden).toBe(true);
    expect(ws.getCell(9, 6).value).toBe("عدد الأطفال");
    expect(ws.getCell(9, 7).value).toBe("سن الأطفال");
    // header on row 9, rooms from row 10; DBL 2 is row 11, first blank extra row is 10 + 40
    expect(ws.getCell(11, 4).protection).toEqual({ locked: false });
    expect(ws.getCell(11, 2).protection?.locked).not.toBe(false);
    ws.getCell(11, 4).value = "سارة علي";
    ws.getCell(11, 5).value = "01001234567";
    ws.getCell(11, 6).value = 2;
    ws.getCell(11, 7).value = "5، 9";
    ws.getCell(50, 2).value = "سنجل (SGL)";
    ws.getCell(50, 4).value = "غرفة زيادة";
    const buf = await wb.xlsx.writeBuffer();

    const read = await readRoomingSheet(buf as ArrayBuffer);
    expect(read.reservationId).toBe(booking.reservation_id);
    expect(read.ref).toBe("R26-00777");
    const plan = planImport(rooms, read.rows);
    expect(plan.ok).toBe(true);
    const dbl = plan.lines.find((l) => l.room_type_id === DBL)!;
    expect(dbl.names[1]).toBe("سارة علي");
    expect(dbl.phones[1]).toBe("01001234567");
    expect(plan.added).toEqual([{ type: "سنجل (SGL)", count: 1, value: 2000 }]);
    // children typed in DBL 2 are sent (priced again); untouched room types send none
    expect(plan.kidsChanged).toBe(1);
    expect(dbl.children?.[1]).toEqual([5, 9]);
    expect(dbl.children?.[0]).toEqual([]);
    expect(plan.lines.find((l) => l.room_type_id === TRP)!.children).toBeUndefined();
  });

  it("the hotel list has every room", async () => {
    const wb = await buildHotelSheet(booking);
    const ws = wb.getWorksheet("Rooming List")!;
    expect(ws.getCell(10, 4).value).toBe("أحمد");
    expect(ws.getCell(49, 2).value).toBe("تربل (TRP)");
  });

  it("a file without the receiver column is refused", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("x").getCell("A1").value = "hello";
    const buf = await wb.xlsx.writeBuffer();
    await expect(readRoomingSheet(buf as ArrayBuffer)).rejects.toThrow("اسم المستلم");
  });
});

describe("outside hotel rooming (owner 2026-11-18)", () => {
  const X1 = "3e3b1d54-7ace-8ea1-d9fe-006cdb531327";
  const ext: DetailRoom = { ...room(X1, "", "دبل", 3), unit_total: 0, external: true };
  const svc = {
    kind: "service",
    ref: "R26-1",
    reservation_id: "r1",
    check_in: "2026-11-22",
    check_out: "2026-11-22",
    nights: 0,
    meal_plan: "",
    hotel: { id: null, name: "فندق X — الغردقة", phone: "", address: "", cover_path: "" },
    rooms: [],
    ext_rooms: [ext],
    service: {
      kind: "hotel",
      details: {
        hotel_name: "فندق X",
        check_in: "2026-11-22",
        check_out: "2026-11-25",
        nights: 3,
        meal_plan: "AI",
      },
    },
  } as unknown as BookingDetail;

  it("an outside hotel is seen with its room lines, dates and name; a flight has no sheet", () => {
    const v = roomingView(svc)!;
    expect(v.rooms).toHaveLength(1);
    expect([v.check_in, v.check_out, v.nights, v.meal_plan, v.hotel.name]).toEqual([
      "2026-11-22",
      "2026-11-25",
      3,
      "AI",
      "فندق X",
    ]);
    expect(sheetRooms(v.rooms)[0]!.type).toBe("دبل");
    expect(
      roomingView({ ...svc, service: { ...svc.service!, kind: "flight" } } as BookingDetail),
    ).toBeNull();
  });

  it("names land on the room lines; extra rooms and children are accepted like a contracted hotel", () => {
    const ok = planImport([ext], [row(5, { key: roomKey(X1, 0), name: "أحمد", phone: "010" })]);
    expect(ok.ok).toBe(true);
    expect(ok.lines[0]).toMatchObject({ room_type_id: X1, names: ["أحمد", "", ""] });
    // a room beyond the booked ones is added (the room line's own night price), not refused
    const more = planImport([ext], [row(5, { key: roomKey(X1, 3), name: "زيادة" })]);
    expect(more.ok).toBe(true);
    expect(more.added[0]?.count).toBe(1);
    expect(more.lines[0]?.names.at(-1)).toBe("زيادة");
    // children are sent so the amendment prices them again
    const kids = planImport(
      [ext],
      [row(5, { key: roomKey(X1, 0), kidsCount: "1", kidsAges: "5" })],
    );
    expect(kids.ok).toBe(true);
    expect(kids.kidsChanged).toBe(1);
    expect(kids.lines[0]?.children).toEqual([[5], [], []]);
  });

  it("a room the sheet puts on a new type leaves its line with its name and joins a new line to price", () => {
    const rows = [
      row(5, { key: roomKey(X1, 1), name: "منى", retype: "سويت" }),
      row(6, { key: roomKey(X1, 0), name: "أحمد" }),
    ];
    const plan = planImport([ext], rows);
    const r = retypedExternal(roomingView(svc)!, plan, rows);
    expect(r?.newLabels).toEqual(["سويت"]);
    expect(r?.moves).toEqual([{ from: "دبل 2", to: "سويت" }]);
    const [dbl, suite] = r!.lines;
    expect(dbl).toMatchObject({ label: "دبل", index: 0, isNew: false });
    expect(dbl!.slots.map((x) => x.name)).toEqual(["أحمد", ""]);
    expect(suite).toMatchObject({ label: "سويت", index: null, isNew: true });
    expect(suite!.slots.map((x) => x.name)).toEqual(["منى"]);
    // a room already on its own type is not a move
    expect(
      retypedExternal(roomingView(svc)!, plan, [
        row(5, { key: roomKey(X1, 1), name: "منى", retype: "دبل" }),
      ]),
    ).toBeNull();
  });
});
