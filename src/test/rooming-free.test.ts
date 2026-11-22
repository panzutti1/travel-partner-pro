// The customer's own rooming sheet (owner 2026-11-19): columns guessed from their titles, rows laid on the
// booked rooms by dates / hotel / room type.
import { describe, expect, it } from "vitest";
import type { DetailRoom } from "@/features/hotel-bookings/api";
import {
  assignFreeRows,
  bookedTypes,
  columnValues,
  freeTypes,
  guessType,
  findHeader,
  freeDate,
  freeRows,
  guessColumns,
} from "@/features/hotel-bookings/rooming-free";
import { parseCsv } from "@/features/hotel-bookings/rooming-excel";
import { planImport, retypedRooms, splitGroupRows } from "@/features/hotel-bookings/rooming";
import { applyDraftSheet } from "@/features/new-booking/model";
import { emptyHotel } from "@/features/new-booking/HotelLineCard";
import { linesFromSheet } from "@/features/new-booking/amend";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const DBL = "11111111-1111-4111-8111-111111111111";
const TRP = "33333333-3333-4333-8333-333333333333";
const room = (id: string, code: string, name: string, qty: number): DetailRoom =>
  ({
    room_type_id: id,
    code,
    name,
    qty,
    unit_total: 0,
    per_night: 0,
    total: 0,
    guest_names: [],
  }) as DetailRoom;

describe("guessing the columns", () => {
  it("Arabic and English titles, the hotel / ages / phone before the look-alikes", () => {
    expect(
      guessColumns([
        "م",
        "اسم النزيل",
        "نوع الغرفة",
        "رقم الغرفة",
        "رقم الموبايل",
        "تاريخ الوصول",
        "تاريخ المغادرة",
        "سن الأطفال",
        "ملاحظات",
      ]),
    ).toEqual({
      name: 1,
      type: 2,
      number: 3,
      phone: 4,
      checkIn: 5,
      checkOut: 6,
      ages: 7,
      notes: 8,
    });
    expect(
      guessColumns(["Guest Name", "Room Type", "Check-in", "Nights", "Hotel Name", "Mobile"]),
    ).toEqual({
      name: 0,
      type: 1,
      checkIn: 2,
      nights: 3,
      hotel: 4,
      phone: 5,
    });
  });

  it("finds the header under a title and reads dates the way customers write them", () => {
    const t = [
      ["شركة النيل — كشف تسكين"],
      [],
      ["الاسم", "الغرفة", "الوصول"],
      ["أحمد", "دبل", "3/12/2026"],
    ];
    expect(findHeader(t)).toBe(2);
    expect(freeDate("3 Dec 2026")).toBe("2026-12-03");
    expect(freeDate("٣ ديسمبر ٢٠٢٦")).toBe("2026-12-03");
    expect(freeDate("46359")).toBe("2026-12-03");
    expect(freeDate("4/12", 2026)).toBe("2026-12-04");
  });

  it("reads CSV with quotes", () => {
    expect(parseCsv('name,notes\n"Ali, Sr",x\r\nMona,"a ""b"""')).toEqual([
      ["name", "notes"],
      ["Ali, Sr", "x"],
      ["Mona", 'a "b"'],
    ]);
  });
});

describe("laying the rows on the booked rooms", () => {
  const p1 = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    hotel: "Moaz Resort",
    check_in: "2026-12-03",
    check_out: "2026-12-06",
    rooms: [room(DBL, "DBL", "دبل", 2), room(TRP, "TRP", "تربل", 1)],
    grouped: true,
  };
  const p2 = {
    ...p1,
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    check_in: "2026-12-04",
    rooms: [room(DBL, "DBL", "دبل", 1)],
  };
  const table = [
    ["Name", "Room", "Room No", "Arrival", "Departure", "Phone"],
    ["Ahmed", "Double", "101", "2026-12-03", "2026-12-06", "0100"],
    ["Sara", "Double", "101", "", "", ""],
    ["Karim", "Triple", "102", "2026-12-03", "2026-12-06", ""],
    ["Mona", "DBL", "201", "4/12/2026", "6/12/2026", ""],
    ["Omar", "Double", "103", "2026-12-03", "2026-12-06", ""],
    ["Extra", "Double", "104", "2026-12-03", "2026-12-06", ""],
  ];

  it("one row per room (same room number = one room), by dates and type", () => {
    const rows = freeRows(table, 0, guessColumns(table[0]!));
    expect(rows.map((r) => r.name)).toEqual(["Ahmed + Sara", "Karim", "Mona", "Omar", "Extra"]);
    const r = assignFreeRows([p1, p2], rows);
    const by = splitGroupRows(r.rows);
    expect(by.get(p1.id)!.map((x) => x.key)).toEqual([`${DBL}#1`, `${TRP}#1`, `${DBL}#2`]);
    expect(by.get(p2.id)!.map((x) => x.name)).toEqual(["Mona"]);
    expect(r.extra.map((x) => [x.name, x.period, x.label])).toEqual([
      ["Extra", p1.id, "دبل (DBL)"],
    ]);
    const plan = planImport(p1.rooms, by.get(p1.id)!);
    expect(plan.ok).toBe(true);
    expect(plan.lines.find((l) => l.room_type_id === DBL)!.names).toEqual(["Ahmed + Sara", "Omar"]);
  });

  it("rows beyond every booked room come back as rooms to add", () => {
    const one = { ...p1, rooms: [room(DBL, "DBL", "دبل", 1)], grouped: false };
    const r = assignFreeRows(
      [one],
      [
        {
          row: 2,
          name: "A",
          phone: "",
          type: "",
          number: "",
          checkIn: "",
          checkOut: "",
          hotel: "",
          kids: "",
          ages: "",
          notes: "",
        },
        {
          row: 3,
          name: "B",
          phone: "",
          type: "",
          number: "",
          checkIn: "",
          checkOut: "",
          hotel: "",
          kids: "",
          ages: "",
          notes: "",
        },
      ],
    );
    expect(r.rows.map((x) => x.key)).toEqual([`${DBL}#1`]);
    expect(r.extra.map((x) => [x.name, x.period, x.checkIn])).toEqual([["B", p1.id, "2026-12-03"]]);
  });
});

describe("what the written room types mean", () => {
  const p = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    hotel: "Moaz Resort",
    check_in: "2026-12-03",
    check_out: "2026-12-06",
    rooms: [room(DBL, "DBL", "دبل", 1), room(TRP, "TRP", "تربل", 1)],
    grouped: false,
  };
  const types = bookedTypes([p]);
  const blank = {
    phone: "",
    number: "",
    checkIn: "",
    checkOut: "",
    hotel: "",
    kids: "",
    ages: "",
    notes: "",
  };

  it("lists the values of the column and guesses the known ones", () => {
    expect(types).toEqual(["دبل (DBL)", "تربل (TRP)"]);
    const t = [
      ["الاسم", "النوع"],
      ["أ", "فام"],
      ["ب", "ثلاثي"],
      ["ج", "فام"],
      ["د", "DBL"],
    ];
    expect(columnValues(t, 0, 1)).toEqual(["فام", "ثلاثي", "DBL"]);
    expect(guessType("ثلاثي", types)).toBe("تربل (TRP)");
    expect(guessType("DBL", types)).toBe("دبل (DBL)");
    expect(guessType("فام", types)).toBe("");
  });

  it("the agent's answer wins: «فام» = دبل", () => {
    const r = assignFreeRows(
      [p],
      [
        { row: 2, name: "أحمد", type: "فام", ...blank },
        { row: 3, name: "منى", type: "ثلاثي", ...blank },
      ],
      { فام: "دبل (DBL)" },
    );
    expect(r.rows.map((x) => x.key)).toEqual([`${DBL}#1`, `${TRP}#1`]);
    expect(r.issues).toEqual([]);
  });
});

describe("a room on another type of the hotel («single» while only doubles were booked)", () => {
  const SGL = "22222222-2222-4222-8222-222222222222";
  const blank = {
    phone: "",
    number: "",
    checkIn: "",
    checkOut: "",
    hotel: "",
    kids: "",
    ages: "",
    notes: "",
  };
  const p = {
    id: "L10",
    hotel: "Moaz Resort",
    check_in: "2026-12-03",
    check_out: "2026-12-06",
    rooms: [room(DBL, "DBL", "دبل", 2)],
    grouped: true,
  };

  it("the row takes a booked room and says its new type; the dialog lists the hotel's other types", () => {
    expect(freeTypes(["دبل (DBL)"], ["سنجل (SGL)", "دبل (DBL)", "تربل (TRP)"])).toEqual({
      booked: ["دبل (DBL)"],
      other: ["سنجل (SGL)", "تربل (TRP)"],
    });
    const r = assignFreeRows(
      [p],
      [
        { row: 2, name: "أحمد", type: "Double", ...blank },
        { row: 3, name: "منى", type: "Single", ...blank },
      ],
      { double: "دبل (DBL)", single: "سنجل (SGL)" },
    );
    expect(r.rows.map((x) => [x.key, x.retype])).toEqual([
      [`L10|${DBL}#1`, undefined],
      [`L10|${DBL}#2`, "سنجل (SGL)"],
    ]);
  });

  it("before booking: the card's rooms change (1 double + 1 single), the agreed price is cleared", () => {
    const card = {
      ...emptyHotel(10, "2026-12-03", "2026-12-06"),
      hotelId: "h",
      sold: "9000",
      rooms: [
        { id: SGL, name: "سنجل", code: "SGL", occupancy: 1, qty: 0 },
        { id: DBL, name: "دبل", code: "DBL", occupancy: 2, qty: 2 },
      ],
    };
    const by = new Map([
      ["L10", [{ key: `${DBL}#2`, name: "منى", phone: "", notes: "", retype: "سنجل (SGL)" }]],
    ]);
    const res = applyDraftSheet([card], by, (l) =>
      l === "سنجل (SGL)" ? { id: SGL, name: "سنجل", code: "SGL", occupancy: 1 } : undefined,
    );
    expect(res.retyped).toBe(1);
    const l = res.lines[0] as typeof card;
    expect(l.rooms.map((r) => [r.code, r.qty])).toEqual([
      ["SGL", 1],
      ["DBL", 1],
    ]);
    expect(l.sold).toBe("");
    expect(l.roomInfo?.[`${SGL}#1`]?.name).toBe("منى");
  });

  it("after booking: an amendment with the room moved to the new type, its name with it", () => {
    const v = {
      reservation_id: "r",
      kind: "hotel",
      rooms: [{ ...room(DBL, "DBL", "دبل", 2), guest_names: ["أحمد", "منى"] }],
    } as unknown as BookingDetail;
    const rows = [
      {
        row: 3,
        key: `${DBL}#2`,
        type: "",
        name: "منى",
        phone: "",
        notes: "",
        retype: "سنجل (SGL)",
      },
    ];
    const plan = planImport(v.rooms, rows);
    const r = retypedRooms(v, plan, rows, (l) => (l === "سنجل (SGL)" ? SGL : undefined))!;
    expect(r.moves).toEqual([{ from: "دبل (DBL) 2", to: "سنجل (SGL)" }]);
    expect(r.rooms.map((x) => [x.room_type_id, x.qty, x.guest_names])).toEqual([
      [DBL, 1, ["أحمد"]],
      [SGL, 1, ["منى"]],
    ]);
  });
});

describe("rooms and periods the sheet has and the booking doesn't", () => {
  const blank = { phone: "", number: "", hotel: "", kids: "", ages: "", notes: "" };
  const one = {
    id: "L10",
    hotel: "Moaz Resort",
    check_in: "2026-12-03",
    check_out: "2026-12-06",
    rooms: [room(DBL, "DBL", "دبل", 1)],
    grouped: true,
  };

  it("before booking: an extra room joins its period, a room on new dates makes a new period", () => {
    const r = assignFreeRows(
      [one],
      [
        { row: 2, name: "أحمد", type: "", checkIn: "2026-12-03", checkOut: "2026-12-06", ...blank },
        { row: 3, name: "منى", type: "", checkIn: "2026-12-03", checkOut: "2026-12-06", ...blank },
        { row: 4, name: "كريم", type: "", checkIn: "2026-12-10", checkOut: "2026-12-12", ...blank },
      ],
    );
    expect(r.extra.map((x) => [x.name, x.period])).toEqual([
      ["منى", "L10"],
      ["كريم", ""],
    ]);
    const card = {
      ...emptyHotel(10, "2026-12-03", "2026-12-06"),
      hotelId: "h",
      rooms: [{ id: DBL, name: "دبل", code: "DBL", occupancy: 2, qty: 1 }],
    };
    const res = applyDraftSheet([card], splitGroupRows(r.rows), () => undefined, r.extra);
    expect(res.added).toBe(2);
    expect(res.lines.map((l) => [l.checkIn, (l as typeof card).rooms[0]!.qty, l.periodOf])).toEqual(
      [
        ["2026-12-03", 2, undefined],
        ["2026-12-10", 1, 10],
      ],
    );
    expect((res.lines[1] as typeof card).roomInfo?.[`${DBL}#1`]?.name).toBe("كريم");
  });

  it("after booking: rooms on new dates become new lines of the same hotel for «ضيف خدمة»", () => {
    const base = {
      reservation_id: "r",
      kind: "hotel",
      currency: "EGP",
      meal_plan: "HB",
      check_in: "2026-12-03",
      check_out: "2026-12-06",
      hotel: { id: "h", name: "Moaz Resort" },
      rooms: [room(DBL, "DBL", "دبل", 1)],
    } as unknown as BookingDetail;
    const ls = linesFromSheet(
      base,
      [
        {
          checkIn: "2026-12-10",
          checkOut: "2026-12-12",
          label: "دبل (DBL)",
          name: "كريم",
          phone: "",
          notes: "",
        },
        {
          checkIn: "2026-12-10",
          checkOut: "2026-12-12",
          label: "",
          name: "هالة",
          phone: "",
          notes: "",
        },
      ],
      [{ id: DBL, name: "دبل", code: "DBL", occupancy: 2 }],
    );
    expect(ls).toHaveLength(1);
    const l = ls[0]!;
    expect(l).toMatchObject({
      type: "hotel",
      hotelId: "h",
      meal: "HB",
      checkIn: "2026-12-10",
      sold: "",
    });
    expect(l.type === "hotel" && l.rooms[0]!.qty).toBe(2);
    expect(l.type === "hotel" && l.roomInfo?.[`${DBL}#2`]?.name).toBe("هالة");
    expect("roomNotes" in l).toBe(false);
  });
});

describe("a customer's doctors list (owner 2026-11-19, R26-00662)", () => {
  it("two name columns make one room; booked rooms nobody is in are cleared", () => {
    const t = [
      [
        "no.",
        "Doctor name",
        "اسم المستلم",
        "Doctor name",
        "English Name",
        "Check in",
        "Check out",
        "single/double",
        "bed",
      ],
      [
        "1",
        "منال",
        "Manal Osman",
        "سلوى",
        "Salwa Asim",
        "2026-11-26",
        "2026-11-30",
        "double",
        "2 bed",
      ],
      ["2", "نزار", "NIZAR OSMAN", "", "", "2026-11-26", "2026-11-30", "single", ""],
    ];
    const g = guessColumns(t[0]!);
    expect(g).toMatchObject({ type: 7, checkIn: 5, checkOut: 6, name: 1, name2: 2 });
    const rows = freeRows(t, 0, { ...g, name: 2, name2: 4 });
    expect(rows.map((r) => r.name)).toEqual(["Manal Osman + Salwa Asim", "NIZAR OSMAN"]);
    const p = {
      id: "r",
      hotel: "Rewaya",
      check_in: "2026-11-26",
      check_out: "2026-11-30",
      rooms: [{ ...room(DBL, "DBL", "دبل", 3), guest_names: ["old 1", "old 2", "old 3"] }],
      grouped: false,
    };
    const r = assignFreeRows([p], rows, { double: "دبل (DBL)" });
    const plan = planImport(p.rooms, r.rows);
    expect(plan.lines[0]!.names).toEqual(["Manal Osman + Salwa Asim", "NIZAR OSMAN", ""]);
  });
});

describe("more rooms of a type than booked", () => {
  it("the extra double turns the free single into a double instead of adding a room (R26-00671)", () => {
    const D = room("d", "DBL", "دبل", 1);
    const S = room("s", "SGL", "سنجل", 1);
    const period = {
      id: "p1",
      hotel: "هوتيل",
      check_in: "2026-11-26",
      check_out: "2026-11-30",
      rooms: [D, S],
      grouped: true,
    };
    const row = (n: number, type: string) => ({
      row: n,
      name: `ضيف ${n}`,
      phone: "",
      type,
      number: "",
      checkIn: "2026-11-26",
      checkOut: "2026-11-30",
      hotel: "",
      kids: "",
      ages: "",
      notes: "",
    });
    const r = assignFreeRows([period], [row(1, "double"), row(2, "double")]);
    const named = r.rows.filter((x) => x.name);
    expect(named).toHaveLength(2);
    expect(named[1]).toMatchObject({ key: "p1|s#1", retype: "دبل (DBL)" });
    expect(r.extra).toHaveLength(0);
    expect(r.issues).toHaveLength(1);
  });

  it("with no free room left in its period the extra double is a room to add", () => {
    const D = room("d", "DBL", "دبل", 1);
    const period = {
      id: "p1",
      hotel: "هوتيل",
      check_in: "2026-11-26",
      check_out: "2026-11-30",
      rooms: [D],
      grouped: true,
    };
    const row = (n: number) => ({
      row: n,
      name: `ضيف ${n}`,
      phone: "",
      type: "double",
      number: "",
      checkIn: "2026-11-26",
      checkOut: "2026-11-30",
      hotel: "",
      kids: "",
      ages: "",
      notes: "",
    });
    const r = assignFreeRows([period], [row(1), row(2)]);
    expect(r.extra).toHaveLength(1);
    expect(r.extra[0]).toMatchObject({ period: "p1", row: 2, label: "دبل (DBL)" });
  });
});
