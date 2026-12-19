import { describe, expect, it } from "vitest";
import {
  hotelDeal,
  hotelRows,
  isOver,
  nightsSplit,
  payState,
  copyText,
  groupOfId,
  inStatus,
  lastUpdate,
  mergedLog,
  moneyOf,
  pageButtons,
  pageOf,
  payWord,
  peopleOf,
  sortTable,
  statusOf,
  stayOf,
  titleOf,
} from "@/features/bookings-workspace/model";

const room = (o: Record<string, unknown>) => ({
  room_type_id: "t",
  code: "DBL",
  name: "دبل",
  qty: 1,
  guest_names: [],
  ...o,
});
const det = (o: Record<string, unknown>) =>
  ({
    reservation_id: "r1",
    ref: "R26-00010-1",
    kind: "hotel",
    stage: "confirmed",
    currency: "EGP",
    due: 1000,
    paid: 400,
    outstanding: 600,
    check_in: "2026-12-10",
    check_out: "2026-12-14",
    created_at: "2026-12-01T09:00:00Z",
    events: [],
    rooms: [],
    hotel: { name: "فندق مارين", cover_path: "", address: "الغردقة" },
    customer: { name: "روز ترافيل" },
    service: null,
    ...o,
  }) as never;

describe("bookings workspace model", () => {
  it("status words and views", () => {
    expect(statusOf("confirmed")).toEqual({ label: "مؤكد", tone: "ok" });
    expect(statusOf("cancelled").tone).toBe("bad");
    expect(inStatus("done", "open")).toBe(false);
    expect(inStatus("collect", "open")).toBe(true);
    expect(inStatus("cancelled", "all")).toBe(true);
    expect(inStatus("cancelled", "cancelled")).toBe(true);
    expect(inStatus("hotel", "collect")).toBe(false);
  });
  it("pay word over the booking's currencies", () => {
    const g = (due: number, paid: number, outstanding: number) =>
      ({ section: "collect", money: [{ currency: "EGP", due, paid, outstanding }] }) as never;
    expect(payWord(g(100, 0, 100)).label).toBe("مدفعش");
    expect(payWord(g(100, 40, 60)).label).toBe("مدفوع جزء");
    expect(payWord(g(100, 100, 0)).label).toBe("خالص");
    expect(payWord(g(100, 120, -20)).label).toBe("زيادة للعميل");
    expect(payWord({ section: "cancelled", money: [] } as never).label).toBe("—");
  });
  it("money, stay and people of the live services", () => {
    const a = det({
      rooms: [room({ qty: 2, guest_names: ["أحمد علي + منى", "سارة"], guest_phones: ["0100"] })],
    });
    const b = det({
      reservation_id: "r2",
      ref: "R26-00010-2",
      kind: "service",
      due: 300,
      paid: 300,
      outstanding: 0,
      check_in: "2026-12-14",
      check_out: "2026-12-14",
      service: { kind: "transport", title: "نقل مطار", guest_names: ["أحمد علي", "كريم"] },
    });
    const c = det({
      reservation_id: "r3",
      stage: "cancelled",
      due: 999,
      paid: 0,
      outstanding: 999,
    });
    expect(moneyOf([a, b, c])).toEqual({ EGP: { due: 1300, paid: 700, left: 600, extra: 0 } });
    // R26-00097: 16,500 planned at the hotel → 6,420 extra on the hotel + 3,900 transfer debt with no date
    const hotel = det({
      due: 22380,
      paid: 12300,
      outstanding: 10080,
      payment_plan: { extra_left: 6420, debt_left: 3900 },
    });
    const ride = det({
      reservation_id: "r2",
      kind: "service",
      due: 3900,
      paid: 0,
      outstanding: 3900,
      payment_plan: { extra_left: 0, debt_left: 0 },
    });
    expect(moneyOf([hotel, ride])).toEqual({
      EGP: { due: 26280, paid: 12300, left: 16500, extra: 2520 },
    });
    expect(stayOf([a, b, c])).toMatchObject({
      start: "2026-12-10",
      end: "2026-12-14",
      nights: 4,
      rooms: 2,
      hotels: 1,
    });
    expect(peopleOf([a, b, c]).map((x) => x.name)).toEqual(["أحمد علي", "منى", "سارة", "كريم"]);
    expect(peopleOf([a])[0]!.phone).toBe("0100");
  });
  it("log merged newest first; last update", () => {
    const a = det({
      events: [{ event: "created", reason: "", details: {}, at: "2026-12-01T09:00:00Z", by: "x" }],
    });
    const b = det({
      ref: "R26-00010-2",
      events: [
        { event: "hotel_confirmed", reason: "", details: {}, at: "2026-12-03T09:00:00Z", by: null },
      ],
    });
    expect(mergedLog([a, b]).map((e) => e.ref)).toEqual(["R26-00010-2", "R26-00010-1"]);
    expect(lastUpdate([a, b])).toBe("2026-12-03T09:00:00Z");
  });
  it("copy text names the booking number and totals", () => {
    const t = copyText([det({})], "R26-00010-1");
    expect(t).toContain("حجز R26-00010 — روز ترافيل");
    expect(t).toContain("EGP 1,000");
  });
  it("table: title, sort, pages, find the booking of a service", () => {
    const row = (key: string, ref: string, start: string, left: number, titles: string[]) =>
      ({
        key,
        section: "collect",
        start,
        end: start,
        lead: { ref, customer_name: ref, created_at: start },
        members: titles.map((t, i) => ({
          reservation_id: `${key}-${i}`,
          title: t,
          ref,
          stage: "confirmed",
        })),
        money: [{ currency: "EGP", due: 100, paid: 0, outstanding: left }],
      }) as never;
    const rows = [
      row("a", "R2", "2026-12-05", 10, ["X", "X", "Y"]),
      row("b", "R1", "2026-12-01", 50, ["Z"]),
    ];
    expect(titleOf(rows[0]!)).toBe("X + Y");
    expect(sortTable(rows, { key: "left", dir: -1 }).map((g: { key: string }) => g.key)).toEqual([
      "b",
      "a",
    ]);
    expect(sortTable(rows, { key: "start", dir: 1 }).map((g: { key: string }) => g.key)).toEqual([
      "b",
      "a",
    ]);
    expect(groupOfId(rows, "a-2")).toBe(rows[0]);
    expect(groupOfId(rows, "zz")).toBeNull();
    expect(pageOf([1, 2, 3, 4, 5], 9, 2)).toEqual({ rows: [5], page: 3, pages: 3, start: 4 });
    expect(pageButtons(5, 10)).toEqual([1, 0, 4, 5, 6, 0, 10]);
  });
});

describe("payState", () => {
  it("names one currency's totals", () => {
    expect(payState({ due: 100, paid: 0, left: 100 }).label).toBe("مدفعش");
    expect(payState({ due: 100, paid: 40, left: 60 }).label).toBe("مدفوع جزء");
    expect(payState({ due: 100, paid: 100, left: 0 }).label).toBe("خالص");
    expect(payState({ due: 100, paid: 120, left: -20 }).label).toBe("زيادة للعميل");
    expect(payState({ due: 0, paid: 0, left: 0 }).tone).toBe("off");
  });
});

describe("isOver", () => {
  const m = (stage: string, kind: string, service_kind: string, end_date: string) => ({
    stage,
    kind,
    service_kind,
    end_date,
  });
  const today = "2026-12-06";
  it("hides what «المكتملة» holds", () => {
    expect(isOver({ section: "done", members: [] }, today)).toBe(true);
    // a hotel from its check-out day
    expect(
      isOver({ section: "checkin", members: [m("checked_in", "hotel", "", "2026-12-06")] }, today),
    ).toBe(true);
    expect(
      isOver({ section: "checkin", members: [m("checked_in", "hotel", "", "2026-12-07")] }, today),
    ).toBe(false);
    // not checked in = not over, even past its end
    expect(
      isOver({ section: "collect", members: [m("confirmed", "hotel", "", "2026-12-01")] }, today),
    ).toBe(false);
    // a ride is over once it happened; a hotel + ride only when both are
    expect(
      isOver(
        { section: "checkin", members: [m("checked_in", "service", "transport", "2026-12-09")] },
        today,
      ),
    ).toBe(true);
    expect(
      isOver(
        {
          section: "checkin",
          members: [
            m("checked_in", "service", "transport", "2026-12-03"),
            m("checked_in", "hotel", "", "2026-12-08"),
          ],
        },
        today,
      ),
    ).toBe(false);
    // cancelled lines don't count; all cancelled = not over
    expect(
      isOver({ section: "cancelled", members: [m("cancelled", "hotel", "", "2026-12-01")] }, today),
    ).toBe(false);
  });
});

describe("hotel view", () => {
  it("splits nights into weekdays and weekend (ISO days)", () => {
    // 2026-12-03 is a Thursday: Thu, Fri, Sat, Sun nights
    expect(nightsSplit("2026-12-03", "2026-12-07", [4, 5])).toEqual({ week: 2, weekend: 2 });
    expect(nightsSplit("", "2026-12-07")).toEqual({ week: 0, weekend: 0 });
  });
  it("reads an outside hotel's room lines with weekend prices", () => {
    const d = {
      kind: "service" as const,
      rooms: [],
      check_in: "2026-12-03",
      check_out: "2026-12-07",
      nights: 4,
      service: {
        details: {
          channel: "intermediary",
          check_in: "2026-12-03",
          check_out: "2026-12-07",
          weekend_days: [4, 5],
          room_lines: [
            { room: "دبل", qty: 2, cost_night: "3600", sell_night: "3700", sell_weekend: "4000" },
          ],
        },
      },
    } as unknown as Parameters<typeof hotelRows>[0];
    const [r] = hotelRows(d);
    expect(r!.qty).toBe(2);
    expect(r!.sellTotal).toBe(2 * (2 * 3700 + 2 * 4000));
    expect(r!.costTotal).toBe(2 * 4 * 3600);
    expect(hotelDeal(d as never)).toBe("intermediary");
  });
  it("reads a contracted hotel's rooms as booked", () => {
    const d = {
      kind: "hotel" as const,
      rooms: [
        {
          room_type_id: "t",
          code: "DBL",
          name: "دبل",
          qty: 2,
          per_night: 3600,
          unit_total: 14400,
          total: 28800,
        },
      ],
      service: null,
      check_in: "",
      check_out: "",
      nights: 4,
    } as unknown as Parameters<typeof hotelRows>[0];
    expect(hotelRows(d)[0]).toMatchObject({
      room: "دبل",
      qty: 2,
      sellNight: 3600,
      sellTotal: 28800,
    });
    expect(hotelDeal(d as never)).toBe("contracted");
  });
});
