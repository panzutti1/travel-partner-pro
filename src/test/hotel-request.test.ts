// «نموذج طلب الفندق» (owner 2026-11-30): the message, reading the customer's reply, the hotel / room types, the card.
import { describe, expect, it } from "vitest";
import {
  buildContracted,
  buildExternal,
  guessTypes,
  hotelMatches,
  nameScore,
  parseRequest,
  readDate,
  requestMessage,
  requestPeriods,
  sureMatch,
  writtenTypes,
} from "@/features/new-booking/hotel-request";
import type { ExternalHotelLine, HotelLine, Pax, RoomPick } from "@/features/new-booking/model";

const TODAY = "2026-11-30";
const reply = `📌 اسم الفندق:
   ريكسوس شرم الشيخ

📅 تاريخ الوصول (يوم/شهر/سنة):
   05/12/2026
📅 تاريخ الخروج (يوم/شهر/سنة):
   09/12/2026

🛏️ الغرف — كل غرفة في سطر:
نوع الغرفة | أسماء النزلاء | عدد الأطفال | سن الأطفال
   مثال: تريبل | أحمد سامي | 3 | 4، 7، 10
دبل | أحمد محمد + منى علي | 0 |
تريبل | أحمد سامي | 3 | 4، 7، 10
دبل | كريم حسن | 0 | | من 06/12 لـ 08/12

غرفة تواريخها مختلفة؟ اكتب تاريخها في آخر السطر:
   مثال: دبل | كريم حسن | 0 | | من 06/12 لـ 08/12`;

describe("the message", () => {
  it("is the approved template, with the hotel and its room types when known", () => {
    const m = requestMessage({ hotel: "ريكسوس", types: ["دبل", "تريبل"] });
    expect(m).toContain("📌 اسم الفندق:\n   ريكسوس");
    expect(m).toContain("الأنواع المتاحة: دبل، تريبل");
    expect(m).toContain("مثال: تريبل | أحمد سامي | 3 | 4، 7، 10");
    expect(requestMessage()).toContain("مثال: ريكسوس شرم الشيخ");
    expect(requestMessage()).not.toContain("الأنواع المتاحة");
  });
});

describe("reading the reply", () => {
  const r = parseRequest(reply, TODAY);
  it("hotel and dates", () => {
    expect(r.hotel).toBe("ريكسوس شرم الشيخ");
    expect([r.checkIn, r.checkOut]).toEqual(["2026-12-05", "2026-12-09"]);
    expect(r.issues).toEqual([]);
  });
  it("one room per line, examples and the header skipped", () => {
    expect(r.rooms).toHaveLength(3);
    expect(r.rooms[0]).toMatchObject({ type: "دبل", names: ["أحمد محمد", "منى علي"], ages: [] });
    expect(r.rooms[1]).toMatchObject({ type: "تريبل", kids: 3, ages: [4, 7, 10], issues: [] });
    expect(r.rooms[2]).toMatchObject({ checkIn: "2026-12-06", checkOut: "2026-12-08" });
  });
  it("Arabic digits, a date with no year (the nearest coming one), across new year", () => {
    expect(readDate("٠٥/١٢/٢٠٢٦", TODAY).iso).toBe("2026-12-05");
    expect(readDate("5/12", TODAY)).toEqual({ iso: "2026-12-05", guessed: true });
    expect(readDate("3/11", TODAY).iso).toBe("2027-11-03");
    expect(readDate("5/12/26", TODAY).iso).toBe("2026-12-05");
    const ny = parseRequest("اسم الفندق: x\nالوصول: 30/12\nالخروج: 2/1\nدبل | أ | 0 |", TODAY);
    expect([ny.checkIn, ny.checkOut]).toEqual(["2026-12-30", "2027-01-02"]);
  });
  it("values on the same line as the label", () => {
    const x = parseRequest(
      "الفندق: هيلتون\nتاريخ الوصول: 10/12/2026\nتاريخ الخروج: 12/12/2026\nسنجل | علي | |",
      TODAY,
    );
    expect([x.hotel, x.checkIn, x.checkOut]).toEqual(["هيلتون", "2026-12-10", "2026-12-12"]);
    expect(x.rooms[0]!.kids).toBe(null);
  });
  it("problems are named: children without ages, a bad age, bad dates, nothing written", () => {
    const x = parseRequest(
      "اسم الفندق: x\nالوصول: 10/12/2026\nالخروج: 8/12/2026\nتريبل | أ | 2 | 5\nدبل | ب | 1 | 19\nدبل | ج | 0 | | بكرة",
      TODAY,
    );
    expect(x.issues).toContain("تاريخ الخروج لازم يكون بعد الوصول");
    expect(x.rooms[0]!.issues[0]).toContain("عدد الأطفال 2");
    expect(x.rooms[1]!.issues).toContain("سن الطفل لازم من 0 لـ 17");
    expect(x.rooms[2]!.issues[0]).toContain("مش مفهومة");
    expect(parseRequest("", TODAY).issues).toContain(
      "مفيش ولا غرفة مكتوبة — كل غرفة في سطر فيه «|»",
    );
  });
});

describe("the hotel", () => {
  const hotels = [
    { id: "1", name: "ريكسوس شرم الشيخ" },
    { id: "2", name: "ريكسوس بريميوم سيجيت" },
    { id: "3", name: "هيلتون الغردقة" },
  ];
  it("finds it with typos and other letter forms", () => {
    expect(hotelMatches("ركسوس شرم الشيح", hotels)[0]!.hotel.id).toBe("1");
    expect(hotelMatches("هلتون الغردقه", hotels)[0]!.hotel.id).toBe("3");
    expect(nameScore("ريكسوس شرم الشيخ", "ريكسوس شرم الشيخ")).toBe(1);
  });
  it("asks when two are close or none is", () => {
    expect(sureMatch(hotelMatches("ريكسوس شرم الشيخ", hotels))).toBe(true);
    expect(sureMatch(hotelMatches("ريكسوس", hotels))).toBe(false);
    expect(hotelMatches("ماريوت القاهرة", hotels)).toEqual([]);
  });
});

describe("room types", () => {
  it("guesses the hotel's type, unknown = empty (the agent picks)", () => {
    const g = guessTypes(["دبل", "Triple", "سويت"], ["Double", "Triple", "Single"]);
    expect(g).toEqual({ دبل: "Double", Triple: "Triple", سويت: "" });
    expect(writtenTypes(parseRequest(reply, TODAY))).toEqual(["دبل", "تريبل"]);
  });
});

describe("filling the card", () => {
  const req = parseRequest(reply, TODAY);
  const rooms: RoomPick[] = [
    { id: "D", name: "Double", code: "DBL", occupancy: 2, qty: 0 },
    { id: "T", name: "Triple", code: "TRP", occupancy: 3, qty: 0 },
  ];
  const base = {
    key: 7,
    type: "hotel",
    hotelId: "h1",
    checkIn: "",
    checkOut: "",
    meal: "BB",
    currency: "EGP",
    rooms,
    assign: {},
    sold: "123",
    quoted: { total: 5, min: 1, ready: true },
  } as HotelLine;
  const pax: Pax[] = [{ key: 900, name: "مستلم", phone: "", type: "adult", age: "" }];
  const typeOf = (w: string) =>
    rooms.find((r) => r.name === ({ دبل: "Double", تريبل: "Triple" } as Record<string, string>)[w]);

  it("one line per pair of dates; the card keeps its key, the rest are its periods", () => {
    expect(requestPeriods(req).map((p) => p.rooms.length)).toEqual([2, 1]);
    const { lines, kids, skipped } = buildContracted(req, base, typeOf, pax);
    expect(skipped).toBe(0);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.key).toBe(7);
    expect(lines[0]!.periodOf).toBeUndefined();
    expect(lines[1]!.periodOf).toBe(7);
    expect(lines[0]!.rooms.map((r) => `${r.id}:${r.qty}`)).toEqual(["D:1", "T:1"]);
    expect(lines[1]).toMatchObject({ checkIn: "2026-12-06", checkOut: "2026-12-08" });
    expect(lines[0]!.roomInfo).toEqual({
      "D#1": { name: "أحمد محمد + منى علي", phone: "", notes: "" },
      "T#1": { name: "أحمد سامي", phone: "", notes: "" },
    });
    expect(lines[0]!.sold).toBe("");
    expect(lines[0]!.quoted.ready).toBe(false);
    // the three children, each in the triple, with their ages
    expect(kids.map((k) => k.age)).toEqual(["4", "7", "10"]);
    expect(kids.every((k) => lines[0]!.assign[k.key] === "T#1")).toBe(true);
    expect(lines[0]!.manualAssign).toBe(true);
    expect(lines[0]!.assign[900]).toBe("D#1");
  });
  it("a written type with no hotel type is skipped and counted", () => {
    expect(buildContracted(req, base, () => undefined, pax).skipped).toBe(3);
  });
  it("as an outside hotel: room lines by written type, children per room, names by slot", () => {
    const ext = {
      key: 9,
      type: "external_hotel",
      channel: "direct",
      hotelId: "",
      hotelName: "",
      city: "",
      address: "",
      checkIn: "",
      checkOut: "",
      meal: "BB",
      rooms: [{ key: 1, room: "", qty: 1, cost: "", sell: "" }],
      supplierId: "",
      currency: "EGP",
      pax: null,
    } as ExternalHotelLine;
    const out = buildExternal(req, ext, "فندق جديد");
    expect(out).toHaveLength(2);
    expect(out[0]!.hotelName).toBe("فندق جديد");
    expect(out[0]!.rooms.map((r) => [r.room, r.qty])).toEqual([
      ["دبل", 1],
      ["تريبل", 1],
    ]);
    expect(out[0]!.rooms[1]!.children).toEqual([[4, 7, 10]]);
    expect(out[0]!.rooms[0]!.children).toBeUndefined();
    expect(out[1]!.periodOf).toBe(9);
  });
});
