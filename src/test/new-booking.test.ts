import { describe, expect, it } from "vitest";
import {
  autoAssign,
  buildPayload,
  childAges,
  extNights,
  extRoomsText,
  extTotals,
  firstProblem,
  belowIssues,
  extRoomLine,
  keepAssign,
  lineTotal,
  newPax,
  partySize,
  roomingDraft,
  totals,
  transportTotals,
  routeStops,
  syncExternal,
  type ExternalHotelLine,
  type HotelExtra,
  type HotelLine,
  type Pax,
  type RoomPick,
  type ServiceLine,
} from "@/features/new-booking/model";
import type { SupplierService } from "@/features/hotel-bookings/api";
import {
  emptyPick,
  fromPrice,
  pickPersons,
  pickText,
  pickTotal,
  type Program,
  type ProgramForm,
} from "@/features/new-booking/program";

const dbl = (qty: number): RoomPick => ({ id: "dbl", name: "دبل", code: "DBL", occupancy: 2, qty });
const family = (): Pax[] => [
  newPax({ name: "سارة حسن", phone: "01001112233" }),
  newPax({ name: "كريم حسن", phone: "01004445566" }),
  newPax({ name: "ليلى", phone: "01001112233", type: "child", age: "9" }),
  newPax({ name: "منى علي", phone: "01007778899" }),
];
const hotel = (pax: Pax[], rooms: RoomPick[]): HotelLine => ({
  key: 1,
  type: "hotel",
  hotelId: "h1",
  checkIn: "2026-11-10",
  checkOut: "2026-11-12",
  meal: "BB",
  currency: "EGP",
  rooms,
  assign: autoAssign(pax, rooms),
  sold: "",
  quoted: { total: 4700, min: 4200, ready: true },
});
const flight = (p: Partial<ServiceLine> = {}): ServiceLine => ({
  key: 2,
  type: "service",
  kind: "flight",
  source: "offer",
  offerId: "o1",
  supplierId: "",
  title: "",
  date: "2026-11-10",
  currency: "EGP",
  cost: "",
  sell: "",
  details: {},
  pax: null,
  offer: { sell: 9000, min: 8500, pricing: "person", currency: "EGP" },
  ...p,
});

describe("new booking: rooms", () => {
  it("fills rooms in order: two adults per double, the child stays with its family", () => {
    const pax = family();
    const a = autoAssign(pax, [dbl(2)]);
    expect(a[pax[0]!.key]).toBe("dbl#1");
    expect(a[pax[1]!.key]).toBe("dbl#1");
    expect(a[pax[2]!.key]).toBe("dbl#1");
    expect(a[pax[3]!.key]).toBe("dbl#2");
  });

  it("more adults than beds stay in the last room; fewer rooms drop the extra assignments", () => {
    const pax = family();
    const a = autoAssign(pax, [dbl(1)]);
    expect(new Set(Object.values(a))).toEqual(new Set(["dbl#1"]));
    expect(keepAssign(autoAssign(pax, [dbl(2)]), [dbl(1)])[pax[3]!.key]).toBeUndefined();
  });

  it("children's ages go to their room for the price quote", () => {
    const pax = family();
    expect(childAges(hotel(pax, [dbl(2)]), pax, "dbl", 2)).toEqual([[9], []]);
  });
});

describe("new booking: checks and payload", () => {
  const customer = {
    mode: "new",
    name: "سارة حسن",
    phone: "01001112233",
    kind: "individual",
  } as const;

  it("a digit or one letter in a name box names the person by place (fix 2026-11-27)", () => {
    const pax = family();
    pax[2]!.name = "5";
    expect(firstProblem(customer, pax, [])).toBe(
      "في خانة اسم الطفل 1 مكتوب رقم («5») — اكتب الاسم أو امسحه، والسن ليه خانة لوحده",
    );
    pax[2]!.name = "ل";
    expect(firstProblem(customer, pax, [])).toBe("اسم الطفل 1 («ل») قصير — اكتبه كامل أو امسحه");
  });

  it("asks for what's missing, in page order", () => {
    expect(firstProblem(null, [], [])).toMatch(/الحجز تابع ليها/);
    const pax = family();
    pax[1]!.phone = "12";
    expect(firstProblem(customer, pax, [])).toBe("تليفون كريم حسن مش مظبوط (أو سيبه فاضي)");
    pax[1]!.phone = "";
    expect(firstProblem(customer, pax, [])).toMatch(/خدمة/);
    const ok = family();
    expect(firstProblem(customer, ok, [])).toMatch(/خدمة/);
    ok[2]!.age = "";
    expect(firstProblem(customer, ok, [flight()])).toBe("اكتب سن ليلى");
    const p3 = family();
    expect(firstProblem(customer, p3, [flight({ sell: "20000" })])).toMatch(/الحد الأدنى/);
    // under the minimum may be booked with a reason (held for the GM): not a problem then
    expect(
      firstProblem(customer, p3, [flight({ sell: "20000" })], { allowBelow: true }),
    ).toBeNull();
    expect(belowIssues([flight({ sell: "20000" })], p3)).toEqual([
      expect.stringMatching(/الحد الأدنى للعرض/),
    ]);
    expect(belowIssues([flight()], p3)).toEqual([]);
    expect(firstProblem(customer, p3, [hotel(p3, [dbl(2)]), flight()])).toBeNull();
  });

  it("a customer discount under the hotel's minimum needs the GM (owner 2026-11-18)", () => {
    const p = family();
    const h = (customerDiscount: string, extras: HotelExtra[] = []): HotelLine => ({
      ...hotel(p, [dbl(2)]),
      addons: { extras, customerDiscount, supplierDiscount: "" },
    });
    // list 4700, minimum 4200
    expect(belowIssues([h("500")], p)).toEqual([]);
    expect(belowIssues([h("600")], p)).toEqual([expect.stringMatching(/بعد خصم العميل/)]);
    // an extra counts at its price: 4700 + 300 − 600 = 4400 < 4200 + 300
    expect(
      belowIssues([h("600", [{ key: 1, name: "عشاء", cost: "100", sell: "300" }])], p),
    ).toHaveLength(1);
    expect(firstProblem(customer, p, [h("600")], { allowBelow: true })).toBeNull();
  });

  it("service receiver: names optional, everybody counted, children need an age", () => {
    // a receiver and two people with him, one child — nobody but the receiver named
    const party = partySize([newPax({ name: "أحمد المستلم", phone: "01001112223" })], 2, 1);
    expect(party.map((p) => p.type)).toEqual(["adult", "adult", "adult", "child"]);
    const h = hotel(party, [dbl(2)]);
    expect(firstProblem(customer, party, [h])).toBe("اكتب سن الطفل 1");
    party[3]!.age = "5";
    expect(firstProblem(customer, party, [h])).toBeNull();
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer,
      pax: party,
      lines: [h],
    }) as {
      passengers: { name: string; type: string; age?: number }[];
      receiver: { name: string; phone: string };
    };
    expect(p.passengers).toHaveLength(4);
    expect(p.passengers[1]!.name).toBe("");
    expect(p.passengers[3]).toMatchObject({ name: "", type: "child", age: 5 });
    expect(p.receiver).toEqual({ name: "أحمد المستلم", phone: "01001112223" });
    // fewer people: unnamed rows go first, typed names stay
    party[2]!.name = "كريم";
    const less = partySize(party, 1, 0);
    expect(less.map((x) => x.name)).toEqual(["أحمد المستلم", "كريم"]);
    // a blank receiver is still one person; no receiver name = no receiver in the payload
    const blank = [newPax()];
    const none = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer,
      pax: blank,
      lines: [hotel(blank, [dbl(1)])],
    }) as { passengers: unknown[]; receiver?: unknown };
    expect(none.passengers).toHaveLength(1);
    expect(none.receiver).toBeUndefined();
  });

  it("rooming per room, supplier confirmation and discount reasons go in the payload", () => {
    const pax = family();
    const h: HotelLine = {
      ...hotel(pax, [dbl(2)]),
      supplierConfirmed: true,
      roomInfo: { "dbl#2": { name: "منى علي", phone: "0100 777 8899", notes: "دور عالي" } },
      addons: {
        extras: [],
        customerDiscount: "100",
        supplierDiscount: "0",
        customerDiscountReason: " عميل دايم ",
        supplierDiscountReason: "مش هيتبعت",
      },
    };
    const f = flight({ confirmationNo: " PNR1 " });
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer,
      pax,
      lines: [h, f],
    }) as {
      lines: {
        supplier_confirmed?: boolean;
        confirmation_no?: string;
        rooms?: { info: unknown[] }[];
        addons?: Record<string, unknown>;
      }[];
    };
    expect(p.lines[0]!.supplier_confirmed).toBe(true);
    expect(p.lines[0]!.confirmation_no).toBeUndefined();
    expect(p.lines[0]!.rooms![0]!.info).toEqual([
      { name: "", phone: "", notes: "" },
      { name: "منى علي", phone: "0100 777 8899", notes: "دور عالي" },
    ]);
    expect(p.lines[0]!.addons).toMatchObject({ customer_discount_reason: "عميل دايم" });
    expect(p.lines[0]!.addons).not.toHaveProperty("supplier_discount_reason");
    expect(p.lines[1]).toMatchObject({ supplier_confirmed: true, confirmation_no: "PNR1" });
    const bad: HotelLine = { ...h, roomInfo: { "dbl#1": { name: "", phone: "12", notes: "" } } };
    expect(firstProblem(customer, pax, [bad])).toBe("تليفون الغرفة 1 مش مظبوط (أو سيبه فاضي)");
  });

  it("one name for every room, and the customer's rooming sheet before booking", async () => {
    const pax = [
      newPax({ name: "أحمد المستلم", phone: "01001112223" }),
      newPax({ type: "adult" }),
      newPax({ type: "child", age: "6" }),
    ];
    const h: HotelLine = {
      ...hotel(pax, [dbl(2)]),
      roomMode: "one",
      oneRoom: { name: "", phone: "" },
      kidsRooms: true,
    };
    const p = buildPayload({ key: "k", currency: "EGP", notes: "", customer, pax, lines: [h] }) as {
      lines: { rooms: { info: { name: string; phone: string }[] }[] }[];
    };
    // blank = the receiver, on every room
    expect(p.lines[0]!.rooms[0]!.info.map((x) => x.name)).toEqual(["أحمد المستلم", "أحمد المستلم"]);
    expect(firstProblem(customer, pax, [{ ...h, oneRoom: { name: "", phone: "12" } }])).toBe(
      "تليفون اسم الغرف مش مظبوط (أو سيبه فاضي)",
    );

    const draft = roomingDraft(h, pax, "Moaz Resort", "شركة النيل");
    expect(draft.rooms[0]).toMatchObject({ qty: 2, guest_names: ["أحمد المستلم", "أحمد المستلم"] });
    expect(draft.rooms[0]!.child_ages.flat()).toEqual([6]);
    const { buildCustomerSheet, readRoomingSheet } =
      await import("@/features/hotel-bookings/rooming-excel");
    const wb = await buildCustomerSheet(draft as never);
    const read = await readRoomingSheet((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    // no booking yet: the sheet uploads on the booking page later (same room keys)
    expect(read.reservationId).toBeNull();
    expect(read.rows[0]).toMatchObject({ key: "dbl#1", name: "أحمد المستلم" });
  });

  it("outside hotel: weekday and weekend nights priced apart", () => {
    const rooms = [
      {
        key: 1,
        room: "دبل",
        qty: 2,
        cost: "700",
        sell: "1000",
        costWeekend: "900",
        sellWeekend: "1300",
      },
    ];
    // Thu 10 → Sun 13 Dec 2026: Thu + Fri nights are weekend, Sat is not
    const t = extTotals({
      rooms,
      checkIn: "2026-12-10",
      checkOut: "2026-12-13",
      weekendDays: [4, 5],
    });
    expect(t).toMatchObject({
      nights: 3,
      weekendNights: 2,
      sell: 7200,
      cost: 5000,
      complete: true,
    });
    // no weekend price typed = the weekday price
    const same = extTotals({
      rooms: [{ ...rooms[0]!, costWeekend: "", sellWeekend: "" }],
      checkIn: "2026-12-10",
      checkOut: "2026-12-13",
    });
    expect(same).toMatchObject({ sell: 6000, cost: 4200 });
    expect(extRoomLine(rooms[0]!)).toEqual({
      room: "دبل",
      qty: 2,
      cost_night: 700,
      sell_night: 1000,
      cost_weekend: 900,
      sell_weekend: 1300,
    });
    expect(extRoomLine({ ...rooms[0]!, sellWeekend: "" })).not.toHaveProperty("sell_weekend");
  });

  it("totals: offer per person, agreed hotel price wins", () => {
    const pax = family();
    expect(lineTotal(flight(), pax).amount).toBe(36000);
    expect(lineTotal(flight({ pax: [pax[0]!.key] }), pax).amount).toBe(9000);
    const h = { ...hotel(pax, [dbl(2)]), sold: "4500" };
    expect(totals([h, flight()], pax)).toEqual({ by: { EGP: 40500 }, unknown: false });
  });

  it("payload sends passengers by index and rooms with their guests", () => {
    const pax = family();
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: " ",
      customer,
      pax,
      lines: [hotel(pax, [dbl(2)]), flight({ pax: [pax[0]!.key, pax[3]!.key] })],
    }) as Record<string, unknown>;
    expect(p["new_customer"]).toEqual({
      name: "سارة حسن",
      phone: "01001112233",
      kind: "individual",
    });
    expect((p["passengers"] as unknown[])[2]).toEqual({
      name: "ليلى",
      phone: "01001112233",
      type: "child",
      age: 9,
    });
    const [h, f] = p["lines"] as Record<string, unknown>[];
    expect(h!["rooms"]).toEqual([{ room_type_id: "dbl", qty: 2, guests: [[0, 1, 2], [3]] }]);
    expect(h!["sell_total"]).toBeNull();
    expect(f).toMatchObject({ type: "service", offer_id: "o1", passengers: [0, 3], sell: null });
  });
});

describe("new booking: outside transport", () => {
  const bus = (p: Partial<ServiceLine> = {}): ServiceLine => ({
    key: 3,
    type: "service",
    kind: "transport",
    source: "manual",
    offerId: "",
    supplierId: "s4",
    title: "",
    date: "2026-11-02",
    currency: "EGP",
    cost: "",
    sell: "",
    details: {
      from: "القاهرة",
      to: "الغردقة",
      trip: "round",
      return_date: "2026-11-07",
      seat_price: "900",
      seat_sell: "1100",
    },
    pax: null,
    seatNames: ["سارة", "كريم", "منى"],
    offer: null,
    ...p,
  });

  it("seats are free names, more than the passengers", () => {
    const pax = [newPax({ key: 1, name: "سارة", phone: "01001112233" })];
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c1", name: "سارة", phone: "01001112233" },
      pax,
      lines: [
        {
          ...bus({ seatNames: ["سارة", "أحمد سمير", "سلمى", "يوسف"] }),
          cost: "3600",
          sell: "4400",
        },
      ],
    }) as Record<string, unknown>;
    const [l] = p["lines"] as Record<string, unknown>[];
    expect(l).toMatchObject({ seat_names: ["سارة", "أحمد سمير", "سلمى", "يوسف"], passengers: [0] });
    expect(transportTotals(bus({ seatNames: ["أ", "ب", "ج", "د"] })).sellN).toBe(4400);
  });

  it("totals per seat: agreed price wins over the company price, title from the route", () => {
    expect(transportTotals(bus())).toMatchObject({
      costN: 2700,
      sellN: 3300,
      title: "نقل القاهرة ← الغردقة · ذهاب وعودة · 3 كرسي",
    });
    expect(transportTotals(bus({ details: { ...bus().details, seat_cost: "850" } })).costN).toBe(
      2550,
    );
  });

  it("asks for the route, the company, the return date and a passenger per seat", () => {
    const customer = {
      mode: "new",
      name: "سارة",
      phone: "01001112233",
      kind: "individual",
    } as const;
    const pax = [
      newPax({ key: 1, name: "سارة", phone: "01001112233" }),
      newPax({ key: 2, name: "كريم", phone: "01004445566" }),
      newPax({ key: 3, name: "منى", phone: "01007778899" }),
    ];
    const fill = (l: ServiceLine) => ({ ...l, ...transportTotals(l) });
    expect(
      firstProblem(customer, pax, [fill(bus({ details: { ...bus().details, to: "" } }))]),
    ).toMatch(/من \/ إلى/);
    expect(firstProblem(customer, pax, [fill(bus({ supplierId: "" }))])).toBe("اختار شركة النقل أو اكتب اسمها");
    expect(
      firstProblem(customer, pax, [fill(bus({ details: { ...bus().details, return_date: "" } }))]),
    ).toBe("حدد تاريخ العودة");
    // seats may stay unnamed: one name (or none) is enough
    expect(firstProblem(customer, pax, [fill(bus({ seatNames: ["سارة", "", ""] }))])).toBeNull();
    expect(firstProblem(customer, pax, [fill(bus({ seatNames: ["", ""] }))])).toBeNull();
    expect(firstProblem(customer, pax, [fill(bus())])).toBeNull();
  });
});

describe("new booking: a company's saved pickup points", () => {
  const svc = (p: Partial<SupplierService>): SupplierService => ({
    kind: "transport",
    title: "",
    countries: [],
    route_from: "القاهرة",
    route_to: "الغردقة",
    notes: "",
    is_active: true,
    stops: [
      { side: "go", place: "مدينة نصر — ميدان الحجاز", time: "07:30" },
      { side: "go", place: "رمسيس", time: "08:15" },
      { side: "back", place: "الغردقة — الدهار", time: "15:00" },
    ],
    ...p,
  });
  it("matches the route, and swaps going/back for the opposite direction", () => {
    expect(routeStops([svc({})], "القاهره", "الغردقة").go.map((s) => s.place)).toEqual([
      "مدينة نصر — ميدان الحجاز",
      "رمسيس",
    ]);
    const back = routeStops([svc({})], "الغردقة", "القاهرة");
    expect(back.go).toEqual([{ side: "back", place: "الغردقة — الدهار", time: "15:00" }]);
    expect(back.back).toHaveLength(2);
    expect(routeStops([svc({})], "الإسكندرية", "أسوان")).toEqual({ go: [], back: [] });
  });
});

describe("new booking: outside flight", () => {
  it("title, totals and checks speak about tickets", () => {
    const l: ServiceLine = {
      key: 9,
      type: "service",
      kind: "flight",
      source: "manual",
      offerId: "",
      supplierId: "a1",
      title: "",
      date: "2026-11-10",
      currency: "EGP",
      cost: "",
      sell: "",
      details: {
        from: "القاهرة (CAI)",
        to: "جدة (JED)",
        trip: "round",
        return_date: "2026-11-20",
        airline: "مصر للطيران",
        seat_price: "16000",
        seat_sell: "18500",
      },
      pax: null,
      seatNames: ["سارة حسن", "كريم حسن"],
      offer: null,
    };
    expect(transportTotals(l)).toMatchObject({
      costN: 32000,
      sellN: 37000,
      title: "طيران القاهرة (CAI) ← جدة (JED) · ذهاب وعودة · 2 تذاكر · مصر للطيران",
    });
    const customer = { mode: "existing", id: "c1", name: "سارة", phone: "01001112233" } as const;
    const pax = [newPax({ name: "سارة حسن", phone: "01001112233" })];
    const fill = (x: ServiceLine) => ({ ...x, ...transportTotals(x) });
    expect(firstProblem(customer, pax, [fill({ ...l, supplierId: "" })])).toBe(
      "اختار شركة الطيران / الحجز",
    );
    expect(firstProblem(customer, pax, [fill({ ...l, seatNames: ["سارة حسن", ""] })])).toMatch(
      /زي الباسبور/,
    );
    expect(firstProblem(customer, pax, [fill(l)])).toBeNull();
  });
});

describe("new booking: outside visa", () => {
  it("title from country, type and count; asks for country, company, type and names", () => {
    const l: ServiceLine = {
      key: 11,
      type: "service",
      kind: "visa",
      source: "manual",
      offerId: "",
      supplierId: "v1",
      title: "",
      date: "2026-11-20",
      currency: "EGP",
      cost: "",
      sell: "",
      details: {
        country: "السعودية",
        visa_type: "عمرة",
        entries: "سفرة واحدة",
        seat_price: "4100",
        seat_sell: "4800",
      },
      pax: null,
      seatNames: ["SARA HASSAN", "KARIM HASSAN", "LAILA KARIM"],
      offer: null,
    };
    expect(transportTotals(l)).toMatchObject({
      costN: 12300,
      sellN: 14400,
      title: "تأشيرة السعودية · عمرة · سفرة واحدة · 3 تأشيرات",
    });
    const customer = { mode: "existing", id: "c1", name: "سارة", phone: "01001112233" } as const;
    const pax = [newPax({ name: "سارة", phone: "01001112233" })];
    const fill = (x: ServiceLine) => ({ ...x, ...transportTotals(x) });
    expect(
      firstProblem(customer, pax, [fill({ ...l, details: { ...l.details, country: "" } })]),
    ).toBe("اكتب دولة التأشيرة");
    expect(firstProblem(customer, pax, [fill({ ...l, supplierId: "" })])).toBe(
      "اختار شركة التأشيرات",
    );
    expect(firstProblem(customer, pax, [fill({ ...l, seatNames: ["X"] })])).toMatch(/متقدم/);
    expect(firstProblem(customer, pax, [fill(l)])).toBeNull();
  });
});

describe("umrah programs", () => {
  const prog: Program = {
    days: 15,
    nights: 14,
    route: "القاهرة ← جدة ← المدينة ← القاهرة",
    airline: "مصر للطيران",
    includes: [],
    papers: [],
    notes: "",
    child_age: "2 – 11.9",
    child_price: 31500,
    infant_price: 19500,
    options: [
      { name: "اقتصادي", stays: [], prices: { double: 56500, triple: 49200, quad: 45600 } },
      { name: "مشي", stays: [], prices: { double: 62000, triple: 53000 } },
    ],
  };
  it("prices people per room on the chosen option, children and infants", () => {
    const p = {
      ...emptyPick(1),
      rooms: { double: 0, triple: 3, quad: 0 },
      children: 1,
      infants: 0,
    };
    expect(pickPersons(p)).toBe(4);
    expect(pickTotal(prog, p)).toBe(190500);
    expect(pickText(p)).toBe("3 ثلاثي + 1 طفل");
    expect(pickTotal(prog, { ...p, rooms: { double: 0, triple: 0, quad: 2 } })).toBeNull();
    expect(fromPrice(prog)).toBe(45600);
  });
  it("the booking needs a name for every person and sends the pick", () => {
    const line: ServiceLine = {
      key: 21,
      type: "service",
      kind: "umrah",
      source: "offer",
      offerId: "o9",
      supplierId: "",
      title: "",
      date: "2027-01-03",
      currency: "EGP",
      cost: "",
      sell: "",
      details: {},
      pax: null,
      offer: { sell: 45600, min: null, pricing: "person", currency: "EGP", program: prog },
      programPick: {
        ...emptyPick(0),
        rooms: { double: 2, triple: 0, quad: 0 },
        children: 0,
        infants: 0,
      },
      seatNames: ["MONA ALI", ""],
    };
    const customer = { mode: "existing", id: "c1", name: "منى", phone: "01001112233" } as const;
    const pax = [newPax({ name: "MONA ALI", phone: "01001112233" })];
    expect(firstProblem(customer, pax, [line])).toMatch(/اسم كل فرد/);
    const ok = { ...line, seatNames: ["MONA ALI", "AHMED ALI"] };
    expect(firstProblem(customer, pax, [ok])).toBeNull();
    expect(lineTotal(ok, pax).amount).toBe(113000);
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer,
      pax,
      lines: [ok],
    }) as Record<string, unknown>;
    expect((p["lines"] as Record<string, unknown>[])[0]).toMatchObject({
      offer_id: "o9",
      program: { option: 0, rooms: { double: 2, triple: 0, quad: 0 } },
      seat_names: ["MONA ALI", "AHMED ALI"],
      passengers: [0],
    });
  });
});

describe("another company's umrah program (خارجي)", () => {
  const form: ProgramForm = {
    days: "10",
    nights: "9",
    route: "القاهرة ← جدة ← القاهرة",
    airline: "السعودية",
    includes: ["تذكرة طيران", "إقامة فندقية"],
    papers: "",
    notes: "",
    child_age: "2 – 11.9",
    child_price: "30000",
    child_cost: "27000",
    infant_price: "",
    infant_cost: "",
    options: [
      {
        key: 1,
        name: "اقتصادي",
        stays: [
          { city: "مكة المكرمة", nights: "6", hotel: "منازل العين", note: "" },
          { city: "المدينة المنورة", nights: "3", hotel: "وادي السفراء", note: "" },
        ],
        price: { double: "50000", triple: "45000", quad: "" },
        cost: { double: "46000", triple: "", quad: "" },
      },
    ],
  };
  const base: ServiceLine = {
    key: 31,
    type: "service",
    kind: "umrah",
    source: "manual",
    offerId: "",
    supplierId: "s9",
    title: "",
    date: "2027-02-01",
    currency: "EGP",
    cost: "",
    sell: "",
    details: { program: "عمرة الشتاء" },
    pax: null,
    offer: null,
    extProgram: form,
    programPick: emptyPick(),
    seatNames: [],
  };
  const customer = { mode: "existing", id: "c1", name: "منى", phone: "01001112233" } as const;
  const pax = [newPax({ name: "MONA ALI", phone: "01001112233" })];

  it("prices the pick from the typed prices and company prices", () => {
    const l = syncExternal({
      ...base,
      programPick: { ...emptyPick(), rooms: { double: 2, triple: 0, quad: 0 }, children: 1 },
      seatNames: ["MONA ALI", "AHMED ALI", "OMAR ALI"],
    });
    expect(l.sell).toBe("130000");
    expect(l.cost).toBe("119000");
    expect(l.details["room"]).toBe("2 ثنائي + 1 طفل");
    expect(l.details["hotels"]).toContain("منازل العين");
    expect(l.title).toBe("عمرة عمرة الشتاء · 2 ثنائي + 1 طفل · 3 أفراد");
    expect(firstProblem(customer, pax, [l])).toBeNull();
    // agreed price wins over the list price
    expect(syncExternal({ ...l, details: { ...l.details, agreed_sell: "128000" } }).sell).toBe(
      "128000",
    );
    const p = buildPayload({ key: "k", currency: "EGP", notes: "", customer, pax, lines: [l] });
    expect((p as { lines: Record<string, unknown>[] }).lines[0]).toMatchObject({
      kind: "umrah",
      supplier_id: "s9",
      cost: 119000,
      sell: 130000,
      seat_names: ["MONA ALI", "AHMED ALI", "OMAR ALI"],
      passengers: [0],
    });
  });

  it("stops on a room without a company price, nobody picked, or missing names", () => {
    expect(firstProblem(customer, pax, [syncExternal(base)])).toMatch(/عدد الأفراد/);
    const noCost = syncExternal({
      ...base,
      programPick: { ...emptyPick(), rooms: { double: 0, triple: 1, quad: 0 } },
      seatNames: ["MONA ALI"],
    });
    expect(noCost.cost).toBe("");
    expect(firstProblem(customer, pax, [noCost])).toMatch(/سعر الشركة/);
    const noName = syncExternal({
      ...base,
      programPick: { ...emptyPick(), rooms: { double: 1, triple: 0, quad: 0 } },
      seatNames: [""],
    });
    expect(firstProblem(customer, pax, [noName])).toMatch(/اسم كل فرد/);
  });
});

// ---------------------------------------------------------------- outside hotel: direct / intermediary

const ext = (p: Partial<ExternalHotelLine> = {}): ExternalHotelLine => ({
  key: 9,
  type: "external_hotel",
  channel: "direct",
  hotelId: "h-sea",
  hotelName: "Sea Breeze",
  city: "الغردقة",
  address: "طريق الجونة",
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  meal: "AI",
  rooms: [
    { key: 1, room: "دبل", qty: 2, cost: "700", sell: "1000" },
    { key: 2, room: "تربل", qty: 1, cost: "900", sell: "1300" },
  ],
  supplierId: "",
  currency: "EGP",
  pax: null,
  ...p,
});

describe("outside hotel — rooms priced per night", () => {
  it("counts nights from the dates", () => {
    expect(extNights("2026-12-10", "2026-12-13")).toBe(3);
    expect(extNights("2026-12-13", "2026-12-10")).toBe(0);
    expect(extNights("", "2026-12-10")).toBe(0);
  });
  it("totals = rooms × count × nights (same as the server)", () => {
    const t = extTotals(ext());
    expect(t).toMatchObject({ nights: 3, cost: 6900, sell: 9900, profit: 3000, complete: true });
    expect(t.lines.map((l) => l.sell)).toEqual([6000, 3900]);
    expect(lineTotal(ext(), [])).toEqual({ amount: 9900, currency: "EGP" });
    expect(extRoomsText(ext().rooms)).toBe("2 دبل + 1 تربل");
  });
  it("an unfinished room keeps the total unknown", () => {
    const l = ext({ rooms: [{ key: 1, room: "دبل", qty: 1, cost: "700", sell: "" }] });
    expect(extTotals(l).complete).toBe(false);
    expect(lineTotal(l, []).amount).toBeNull();
  });
  it("asks for the hotel (direct) or the company (intermediary), then each room's prices", () => {
    const c = { mode: "existing" as const, id: "c1", name: "شركة", phone: "01001112233" };
    const pax = [newPax({ name: "أحمد", phone: "" })];
    const p = (l: ExternalHotelLine) => firstProblem(c, pax, [l]);
    // a hotel we don't have: typed by name, needs a contact phone (registered as a supplier on booking, 2026-11-27)
    expect(p(ext({ hotelId: "", hotelName: "" }))).toMatch("اكتب اسم الفندق");
    expect(p(ext({ hotelId: "" }))).toMatch("تليفون التواصل");
    expect(p(ext({ channel: "intermediary", hotelId: "" }))).toMatch("الشركة الوسيط");
    expect(p(ext({ rooms: [{ key: 1, room: "دبل", qty: 1, cost: "", sell: "1000" }] }))).toMatch(
      "تكلفة الليلة",
    );
    expect(p(ext({ rooms: [{ key: 1, room: "دبل", qty: 1, cost: "900", sell: "800" }] }))).toMatch(
      "أقل من التكلفة",
    );
    expect(p(ext())).toBeNull();
  });
  it("sends the channel, the hotel or the company, and the room lines", () => {
    const base = {
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing" as const, id: "c1", name: "شركة", phone: "01001112233" },
      pax: [newPax({ name: "أحمد", phone: "" })],
    };
    const direct = (
      buildPayload({ ...base, lines: [ext()] }) as { lines: Record<string, unknown>[] }
    ).lines[0]!;
    expect(direct).toMatchObject({
      type: "external_hotel",
      channel: "direct",
      hotel_id: "h-sea",
      supplier_id: "",
      address: "طريق الجونة",
      rooms_text: "2 دبل + 1 تربل",
      cost: 6900,
      sell: 9900,
    });
    expect(direct["room_lines"]).toEqual([
      { room: "دبل", qty: 2, cost_night: 700, sell_night: 1000 },
      { room: "تربل", qty: 1, cost_night: 900, sell_night: 1300 },
    ]);
    const via = (
      buildPayload({
        ...base,
        lines: [ext({ channel: "intermediary", hotelId: "h-sea", supplierId: "dmc" })],
      }) as { lines: Record<string, unknown>[] }
    ).lines[0]!;
    expect(via).toMatchObject({ channel: "intermediary", hotel_id: "", supplier_id: "dmc" });
  });
});

// ---------------------------------------------------------------- «إضافات وخصومات»
describe("hotel extras and discounts", () => {
  const addons = {
    extras: [{ key: 1, name: "عشاء رأس السنة", cost: "800", sell: "1200" }],
    customerDiscount: "500",
    supplierDiscount: "300",
  };
  it("extras add to both sides; each discount lowers its own side only", async () => {
    const { addonsTotals } = await import("@/features/new-booking/model");
    expect(addonsTotals(addons)).toMatchObject({
      extrasCost: 800,
      extrasSell: 1200,
      sellDelta: 700,
      costDelta: 500,
      any: true,
    });
    expect(addonsTotals(undefined).any).toBe(false);
  });
  it("the outside hotel's total and payload carry them; the server gets names and numbers", async () => {
    const { lineTotal, buildPayload } = await import("@/features/new-booking/model");
    const l = ext({ addons });
    expect(lineTotal(l, []).amount).toBe(9900 + 700);
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer: { mode: "existing", id: "c", name: "x", phone: "" },
      pax: [{ key: 1, name: "Ali", phone: "", type: "adult", age: "" }],
      lines: [l],
    }) as { lines: { addons: unknown }[] };
    expect(p.lines[0]!.addons).toEqual({
      extras: [{ name: "عشاء رأس السنة", cost: 800, sell: 1200 }],
      customer_discount: 500,
      supplier_discount: 300,
    });
  });
  it("problems: an extra without a name, selling below cost after discounts", async () => {
    const { addonsProblem, firstProblem } = await import("@/features/new-booking/model");
    expect(
      addonsProblem({ ...addons, extras: [{ key: 2, name: "", cost: "5", sell: "9" }] }),
    ).toMatch(/اسم كل إضافة/);
    const pax = [{ key: 1, name: "Ali Hassan", phone: "", type: "adult" as const, age: "" }];
    const customer = { mode: "existing" as const, id: "c", name: "x", phone: "" };
    expect(
      firstProblem(customer, pax, [
        ext({ addons: { extras: [], customerDiscount: "4000", supplierDiscount: "" } }),
      ]),
    ).toMatch(/أقل من التكلفة/);
  });
  it("a gift: the discount may bring the outside hotel to 0 (then it needs the GM), never below", async () => {
    const { firstProblem } = await import("@/features/new-booking/model");
    const pax = [{ key: 1, name: "Ali Hassan", phone: "", type: "adult" as const, age: "" }];
    const customer = { mode: "existing" as const, id: "c", name: "x", phone: "" };
    const gift = (d: string) =>
      firstProblem(customer, pax, [
        ext({ addons: { extras: [], customerDiscount: d, supplierDiscount: "" } }),
      ]);
    expect(gift("9900")).toMatch(/أقل من التكلفة/);
    expect(gift("9900")).not.toMatch(/أكبر من سعر الفندق/);
    expect(gift("9901")).toMatch(/خصم العميل أكبر من سعر الفندق/);
  });
  it("invoice: extras as lines, the discount as a negative line, the service line keeps the rest", async () => {
    const { addonLines } = await import("@/features/documents/model");
    expect(
      addonLines({ addons: { extras: [{ name: "ترانسفير", sell: 250 }], customer_discount: 150 } }),
    ).toEqual([
      { description: "إضافة — ترانسفير", detail: "", qty: 1, unit: 250, total: 250 },
      { description: "خصم", detail: "", qty: 1, unit: -150, total: -150 },
    ]);
  });
});

describe("transport route optional (owner 2026-12-02)", () => {
  it("a company with no route serves every route", async () => {
    const { transportServes, transportRouteLabel } = await import("@/features/new-booking/model");
    const none = { route_from: "", route_to: "" };
    expect(transportServes(none, "القاهرة", "دهب")).toBe(true);
    expect(transportRouteLabel(none)).toBe("كل الخطوط");
    const half = { route_from: "القاهرة", route_to: "" };
    expect(transportServes(half, "القاهرة", "دهب")).toBe(true);
    expect(transportServes(half, "الغردقة", "أسوان")).toBe(false);
    expect(transportRouteLabel(half)).toBe("القاهرة ← أي مكان");
    expect(transportServes({ route_from: "القاهرة", route_to: "دهب" }, "دهب", "القاهرة")).toBe(true);
  });
});

describe("transport company by name (owner 2026-12-02)", () => {
  it("a new company needs its name and a phone", async () => {
    const { newCompanyProblem } = await import("@/features/new-booking/model");
    expect(newCompanyProblem(undefined)).toMatch("اختار شركة النقل");
    expect(newCompanyProblem({ name: "ن", phone: "01001112223", contact: "" })).toMatch("اختار شركة النقل");
    expect(newCompanyProblem({ name: "نقل الصعيد", phone: "0100", contact: "" })).toMatch("تليفون");
    expect(newCompanyProblem({ name: "نقل الصعيد", phone: "0100 111 2223", contact: "" })).toBeNull();
  });
});
