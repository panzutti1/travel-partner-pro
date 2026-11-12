import { describe, expect, it } from "vitest";
import { arrivals, destinations, greeting, owed, placeOf, river } from "@/features/home/model";
import type { SheetRow } from "@/features/hotel-bookings/sheet";

const g = (
  key: string,
  section: string,
  start: string,
  lead: Partial<{ title: string; subtitle: string; service_kind: string | null }> = {},
  outstanding = 0,
): SheetRow =>
  ({
    key,
    section,
    start,
    end: start,
    lead: { title: "", subtitle: "", service_kind: null, ...lead },
    members: [],
    money: [{ currency: "EGP", due: 1000, paid: 1000 - outstanding, outstanding }],
  }) as unknown as SheetRow;

describe("home — greeting and places", () => {
  it("morning until noon, evening after", () => {
    expect(greeting(8)).toBe("صباح الخير");
    expect(greeting(13)).toBe("مساء الخير");
    expect(greeting(2)).toBe("مساء الخير");
  });
  it("puts a booking in its destination from title, city and kind", () => {
    expect(placeOf({ title: "Rixos", subtitle: "شرم الشيخ، جنوب سيناء" })).toBe("sharm");
    expect(placeOf({ title: "Steigenberger", subtitle: "الغردقة، البحر الأحمر" })).toBe("hurghada");
    expect(placeOf({ title: "برنامج رجب", service_kind: "umrah" })).toBe("makkah");
    expect(placeOf({ title: "Marassi", subtitle: "العلمين، مطروح" })).toBe("sahel");
    expect(placeOf({ title: "Old Cataract", subtitle: "أسوان" })).toBe("aswan");
    expect(placeOf({ title: "Mena House", subtitle: "الجيزة" })).toBe("giza");
    expect(placeOf({ title: "تأشيرة", subtitle: "Schengen Desk" })).toBe("other");
  });
});

describe("home — river, arrivals, destinations", () => {
  const rows = [
    g("1", "awaiting", "2026-11-07", { subtitle: "الغردقة، البحر الأحمر" }),
    g("2", "collect", "2026-11-07", { subtitle: "شرم الشيخ" }, 400),
    g("3", "collect", "2026-11-20", { subtitle: "شرم الشيخ" }, 600),
    g("4", "done", "2026-10-01"),
    g("5", "cancelled", "2026-11-07"),
    g("6", "hotel", "2026-11-09"),
  ];
  it("counts every station, finished bookings included, cancelled left out; an old provisional booking counts as waiting for the supplier", () => {
    const r = river(rows);
    expect(r.map((s) => s.key)).toEqual(["hotel", "collect", "confirmed", "checkin", "done"]);
    expect(r.map((s) => s.count)).toEqual([2, 2, 0, 0, 1]);
  });
  it("today's arrivals, else the next ones", () => {
    expect(arrivals(rows, "2026-11-07")).toMatchObject({ today: true, total: 2 });
    const next = arrivals(rows, "2026-11-08");
    expect(next.today).toBe(false);
    expect(next.rows.map((r) => r.key)).toEqual(["6", "3"]);
  });
  it("money still owed on confirmed bookings", () => {
    expect(owed(rows)).toEqual({ EGP: 1000 });
  });
  it("destinations by share, «other» last", () => {
    const d = destinations(rows);
    expect(d[0]).toMatchObject({ place: "sharm", n: 2, share: 40 });
    expect(d.at(-1)!.place).toBe("other");
  });
});
