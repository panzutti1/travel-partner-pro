import { describe, expect, it } from "vitest";
import type { BoardRow } from "@/features/hotel-bookings/api";
import {
  activeFilters,
  alertsOf,
  emptyFilters,
  filterRows,
  payState,
  sheetCsv,
  sheetTotals,
  groupBoard,
  leftWithExtra,
  groupCounts,
  groupPay,
  groupTypes,
  sortRows,
  typeOf,
  type SheetRow,
} from "@/features/hotel-bookings/sheet";

const row = (p: Partial<BoardRow>): BoardRow =>
  ({
    reservation_id: p.ref ?? "r",
    kind: "hotel",
    ref: "R1",
    stage: "awaiting",
    section: "awaiting",
    created_at: "2026-11-01T10:00:00Z",
    created_by_name: "منى",
    customer_id: "c",
    customer_name: "أحمد",
    customer_phone: "010",
    customer_mode: "cash",
    title: "Rixos",
    subtitle: "الغردقة",
    cover_path: "",
    service_kind: null,
    start_date: "2026-11-10",
    end_date: "2026-11-12",
    nights: 2,
    meal_plan: "BB",
    rooms: [],
    rooms_count: 1,
    names_complete: true,
    currency: "EGP",
    due: 1000,
    paid: 0,
    outstanding: 1000,
    confirmation_no: "",
    checked_in_at: null,
    refunded_at: null,
    pending_transfers: 0,
    rejected_transfers: 0,
    credit_hold: null,
    credit_approved: false,
    ...p,
  }) as BoardRow;

const rows = [
  row({ ref: "R1" }),
  row({
    ref: "R2",
    kind: "service",
    service_kind: "visa",
    start_date: "2026-11-20",
    paid: 400,
    outstanding: 600,
    created_by_name: "كريم",
    customer_mode: "credit",
  }),
  row({ ref: "R3", paid: 1000, outstanding: 0, names_complete: false, pending_transfers: 1 }),
];

const refs = (g: SheetRow[]) => g.map((x) => x.lead.ref);

describe("booking sheet", () => {
  it("types, payment state and alerts", () => {
    expect(rows.map(typeOf)).toEqual(["hotel", "visa", "hotel"]);
    expect(rows.map(payState)).toEqual(["unpaid", "part", "paid"]);
    expect(payState(row({ paid: 1200, outstanding: -200 }))).toBe("over");
    expect(alertsOf(rows[2]!)).toEqual(["names", "pending"]);
  });
  it("services booked together are one row; the least advanced service sets the stage", () => {
    const hotel = row({
      ref: "R10",
      group_id: "g1",
      section: "confirmed",
      stage: "confirmed",
      paid: 1000,
      outstanding: 0,
    });
    const visa = row({
      ref: "R11",
      group_id: "g1",
      kind: "service",
      service_kind: "visa",
      section: "awaiting",
      start_date: "2026-11-01",
      due: 500,
      outstanding: 500,
    });
    const g = groupBoard([hotel, visa, rows[0]!]);
    expect(g).toHaveLength(2);
    const trip = g.find((x) => x.key === "g1")!;
    expect(trip.lead.ref).toBe("R11");
    expect(trip.section).toBe("awaiting");
    expect(trip.members.map((m) => m.ref)).toEqual(["R11", "R10"]);
    expect(trip.money).toEqual([{ currency: "EGP", due: 1500, paid: 1000, outstanding: 500 }]);
    expect(trip.start).toBe("2026-11-01");
    expect(groupTypes(trip)).toEqual(["visa", "hotel"]);
    expect(groupPay(trip)).toBe("part");
    expect(groupCounts(g)["awaiting"]).toBe(2);
    expect(groupCounts(g)["confirmed"]).toBe(0);
    expect(filterRows(g, { ...emptyFilters(), type: "hotel" })).toHaveLength(2);
  });
  it("filters by everything on the row", () => {
    const g = groupBoard(rows);
    const f = emptyFilters();
    expect(refs(filterRows(g, { ...f, type: "visa" }))).toEqual(["R2"]);
    expect(refs(filterRows(g, { ...f, from: "2026-11-15" }))).toEqual(["R2"]);
    expect(refs(filterRows(g, { ...f, pay: "unpaid" }))).toEqual(["R1"]);
    expect(refs(filterRows(g, { ...f, staff: "كريم" }))).toEqual(["R2"]);
    expect(refs(filterRows(g, { ...f, mode: "credit" }))).toEqual(["R2"]);
    expect(refs(filterRows(g, { ...f, alert: "names" }))).toEqual(["R3"]);
    expect(refs(filterRows(g, { ...f, dateField: "created", to: "2026-10-31" }))).toEqual([]);
    expect(activeFilters({ ...f, type: "visa", pay: "part" })).toBe(2);
  });
  it("sorts, sums and exports", () => {
    const g = groupBoard(rows);
    expect(refs(sortRows(g, { key: "outstanding", dir: -1 }))).toEqual(["R1", "R2", "R3"]);
    expect(sheetTotals(g)["EGP"]).toEqual({ due: 3000, paid: 1400, outstanding: 1600, n: 3 });
    const csv = sheetCsv(g);
    expect(csv.startsWith("\uFEFFرقم الحجز,")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).toContain("R2,تأشيرات,أحمد");
  });
});

describe("one bookings sheet: «الشغالة» and stage views", () => {
  it("open = every live booking not finished; a stage = only it; cancelled never", async () => {
    const { inView } = await import("@/features/hotel-bookings/sheet");
    expect(inView({ section: "awaiting" }, "open")).toBe(true);
    expect(inView({ section: "refund" }, "open")).toBe(true);
    expect(inView({ section: "done" }, "open")).toBe(false);
    expect(inView({ section: "cancelled" }, "open")).toBe(false);
    expect(inView({ section: "done" }, "done")).toBe(true);
    expect(inView({ section: "hotel" }, "collect")).toBe(false);
  });
});

describe("a planned extra covers the debt with no date (R26-00097)", () => {
  it("«المتبقي» on the sheet = what he will really pay", () => {
    const hotel = row({
      ref: "R26-00097-1",
      group_id: "g",
      currency: "EGP",
      due: 22380,
      paid: 12300,
      outstanding: 10080,
      extra: 6420,
      debt: 3900,
    } as Partial<BoardRow>);
    const ride = row({
      ref: "R26-00097-2",
      group_id: "g",
      kind: "service",
      currency: "EGP",
      due: 3900,
      paid: 0,
      outstanding: 3900,
    } as Partial<BoardRow>);
    const [g] = groupBoard([hotel, ride]);
    const m = g!.money[0]!;
    expect(m.outstanding).toBe(13980);
    expect(m.extra).toBe(2520);
    expect(leftWithExtra(m)).toBe(16500);
  });
});
