import { describe, expect, it } from "vitest";
import {
  buildPayload,
  firstProblem,
  lineTotal,
  newPax,
  onTile,
  syncTrip,
  tileKind,
  type ServiceLine,
} from "@/features/new-booking/model";
import {
  daysText,
  emptyTripPick,
  formTrip,
  readTrip,
  runsOn,
  tripCost,
  tripForm,
  tripFormProblem,
  tripFrom,
  tripPickText,
  tripTotal,
  type Trip,
} from "@/features/new-booking/trip";

const trip: Trip = {
  category: "رحلات يخت",
  destination: "الغردقة",
  start_time: "09:00",
  end_time: "16:00",
  meeting_point: "المارينا",
  days: [1, 6],
  capacity: 20,
  child_age: "6–11",
  includes: ["غدا"],
  excludes: [],
  notes: "",
  pickups: [{ name: "الشيراتون", time: "08:00" }],
  options: [
    {
      name: "بدون نقل",
      per: "person",
      transport: false,
      prices: { adult: 1000, child: 500, infant: 0 },
    },
    { name: "يخت خاص", per: "booking", transport: false, prices: { group: 15000 } },
  ],
};
const customer = { mode: "existing", id: "c1", name: "منى", phone: "01001112233" } as const;

describe("day trips: prices", () => {
  it("per person: adults, children, infants (free)", () => {
    const pk = { ...emptyTripPick(), adults: 2, children: 1, infants: 1 };
    expect(tripTotal(trip, pk)).toBe(2500);
    expect(tripPickText(pk)).toBe("2 كبار + 1 طفل + 1 رضيع");
    expect(tripCost(trip, { options: [{ adult: 700, child: 300, infant: 0 }, {}] }, pk)).toBe(1700);
  });
  it("whole booking: one price whatever the head count; nobody = no price", () => {
    expect(tripTotal(trip, { ...emptyTripPick(1), adults: 5 })).toBe(15000);
    expect(tripTotal(trip, emptyTripPick(1))).toBeNull();
  });
  it("a missing price blocks the total", () => {
    const t = { ...trip, options: [{ ...trip.options[0]!, prices: { adult: 900 } }] };
    expect(tripTotal(t, { ...emptyTripPick(), adults: 1, children: 1 })).toBeNull();
  });
  it("from-price, run days", () => {
    expect(tripFrom(trip)).toEqual({ v: 1000, per: "person" });
    expect(daysText([])).toBe("كل يوم");
    expect(daysText([1, 6])).toBe("السبت، الاتنين");
    expect(runsOn(trip, "2026-11-28")).toBe(true); // Saturday
    expect(runsOn(trip, "2026-11-29")).toBe(false); // Sunday
  });
  it("reads the server shape and round-trips through the form", () => {
    const t = readTrip(JSON.parse(JSON.stringify(trip)));
    expect(t).toEqual(trip);
    const back = formTrip(tripForm(t, { options: [{ adult: 700 }, { group: 11000 }] }));
    expect(back.trip.options).toEqual(trip.options);
    expect(back.cost.options[1]).toEqual({ group: 11000 });
    expect(readTrip({ options: [] })).toBeNull();
  });
  it("the editor says what is missing", () => {
    const f = tripForm(null, null);
    expect(tripFormProblem(f)).toContain("سعر الفرد الكبير");
    f.options[0]!.price.adult = "800";
    expect(tripFormProblem(f)).toBeNull();
  });
});

describe("day trips: booking lines", () => {
  const ours = (p: Partial<ServiceLine> = {}): ServiceLine => ({
    key: 41,
    type: "service",
    kind: "daytrip",
    source: "offer",
    offerId: "t1",
    supplierId: "",
    title: "يخت الغردقة",
    date: "2026-11-28",
    currency: "EGP",
    cost: "",
    sell: "",
    details: {},
    pax: null,
    offer: { sell: 1000, min: null, pricing: "person", currency: "EGP", trip },
    tripPick: emptyTripPick(),
    seatNames: [],
    ...p,
  });

  it("needs people; names are optional", () => {
    expect(firstProblem(customer, [], [ours()])).toContain("عدد الأفراد");
    const l = ours({
      tripPick: { ...emptyTripPick(), adults: 2, pickup: "الشيراتون" },
      seatNames: ["", ""],
    });
    expect(firstProblem(customer, [], [l])).toBeNull();
    expect(lineTotal(l, []).amount).toBe(2000);
  });

  it("sends the pick for the server to price", () => {
    const pax = [newPax({ name: "منى علي" })];
    const l = ours({ tripPick: { ...emptyTripPick(), adults: 2 }, seatNames: ["منى علي", ""] });
    const p = buildPayload({ key: "k", currency: "EGP", notes: "", customer, pax, lines: [l] }) as {
      lines: Record<string, unknown>[];
    };
    expect(p.lines[0]).toMatchObject({
      type: "service",
      offer_id: "t1",
      service_date: "2026-11-28",
      trip: { option: 0, adults: 2, children: 0, infants: 0 },
      seat_names: ["منى علي", ""],
      passengers: [0],
    });
  });

  it("another company's trip: priced on the page, sent as an outside service", () => {
    const base: ServiceLine = {
      ...ours(),
      source: "manual",
      offerId: "",
      offer: null,
      supplierId: "s5",
      title: "",
      date: "2026-12-10",
      details: {
        trip: "سفاري",
        destination: "الغردقة",
        meeting_point: "الشيراتون",
        start_time: "08:00",
        persons: "3",
        unit_sell: "800",
        unit_cost: "600",
      },
      extTrip: tripForm(trip, null),
    };
    const l = syncTrip({ ...base, seatNames: [] });
    expect(l.sell).toBe("2400");
    expect(l.cost).toBe("1800");
    expect(l.seatNames).toHaveLength(3);
    expect(l.details["pickup_time"]).toBe("08:00");
    expect(l.title).toBe("سفاري · الغردقة · 3 أفراد");
    expect(firstProblem(customer, [], [l])).toBeNull();
    const p = buildPayload({
      key: "k",
      currency: "EGP",
      notes: "",
      customer,
      pax: [],
      lines: [l],
    }) as {
      lines: Record<string, unknown>[];
    };
    expect(p.lines[0]).toMatchObject({
      kind: "daytrip",
      supplier_id: "s5",
      cost: 1800,
      sell: 2400,
    });
  });
});

describe("«حج وعمرة» is one tile", () => {
  it("adds umrah and counts both kinds", () => {
    expect(tileKind("pilgrim")).toBe("umrah");
    const line = (kind: ServiceLine["kind"]) =>
      ({ type: "service", kind }) as unknown as ServiceLine;
    expect(onTile("pilgrim", line("hajj"))).toBe(true);
    expect(onTile("pilgrim", line("umrah"))).toBe(true);
    expect(onTile("daytrip", line("daytrip"))).toBe(true);
    expect(onTile("pilgrim", line("visa"))).toBe(false);
  });
});

describe("outside day trip, the simple way (owner 2026-11-28)", () => {
  it("prices per person: unit × persons", async () => {
    const { simpleTrip, simpleTripTitle } = await import("@/features/new-booking/model");
    const d = { trip: "رحلة الجفتون", destination: "الغردقة", persons: "10", unit_sell: "100", unit_cost: "70" };
    const t = simpleTrip(d);
    expect(t.sell).toBe(1000);
    expect(t.cost).toBe(700);
    expect(simpleTripTitle(d)).toBe("رحلة الجفتون · الغردقة · 10 أفراد");
  });
  it("prices the whole group once, and knows the group's maximum", async () => {
    const { simpleTrip } = await import("@/features/new-booking/model");
    const t = simpleTrip({ price_mode: "group", persons: "12", max_group: "15", unit_sell: "8000", unit_cost: "6000" });
    expect(t.sell).toBe(8000);
    expect(t.cost).toBe(6000);
    expect(t.max).toBe(15);
  });
});
