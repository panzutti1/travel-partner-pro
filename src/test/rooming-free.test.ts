// The customer's own rooming sheet (owner 2026-11-19): columns guessed from their titles, rows laid on the
// booked rooms by dates / hotel / room type.
import { describe, expect, it } from "vitest";
import type { DetailRoom } from "@/features/hotel-bookings/api";
import {
  assignFreeRows,
  bookedTypes,
  columnValues,
  guessType,
  findHeader,
  freeDate,
  freeRows,
  guessColumns,
} from "@/features/hotel-bookings/rooming-free";
import { parseCsv } from "@/features/hotel-bookings/rooming-excel";
import { planImport, splitGroupRows } from "@/features/hotel-bookings/rooming";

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
    expect(r.issues.join()).toContain("أكتر من الغرف"); // «Extra»: every room is taken
    const plan = planImport(p1.rooms, by.get(p1.id)!);
    expect(plan.ok).toBe(true);
    expect(plan.lines.find((l) => l.room_type_id === DBL)!.names).toEqual(["Ahmed + Sara", "Omar"]);
  });

  it("rows beyond every booked room are only reported", () => {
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
    expect(r.issues[0]).toContain("أكتر من الغرف");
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
