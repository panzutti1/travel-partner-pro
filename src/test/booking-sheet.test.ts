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
  sortRows,
  typeOf,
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

describe("booking sheet", () => {
  it("types, payment state and alerts", () => {
    expect(rows.map(typeOf)).toEqual(["hotel", "visa", "hotel"]);
    expect(rows.map(payState)).toEqual(["unpaid", "part", "paid"]);
    expect(payState(row({ paid: 1200, outstanding: -200 }))).toBe("over");
    expect(alertsOf(rows[2]!)).toEqual(["names", "pending"]);
  });
  it("filters by everything on the row", () => {
    const f = emptyFilters();
    expect(filterRows(rows, { ...f, type: "visa" }).map((r) => r.ref)).toEqual(["R2"]);
    expect(filterRows(rows, { ...f, from: "2026-11-15" }).map((r) => r.ref)).toEqual(["R2"]);
    expect(filterRows(rows, { ...f, pay: "unpaid" }).map((r) => r.ref)).toEqual(["R1"]);
    expect(filterRows(rows, { ...f, staff: "كريم" }).map((r) => r.ref)).toEqual(["R2"]);
    expect(filterRows(rows, { ...f, mode: "credit" }).map((r) => r.ref)).toEqual(["R2"]);
    expect(filterRows(rows, { ...f, alert: "names" }).map((r) => r.ref)).toEqual(["R3"]);
    expect(
      filterRows(rows, { ...f, dateField: "created", to: "2026-10-31" }).map((r) => r.ref),
    ).toEqual([]);
    expect(activeFilters({ ...f, type: "visa", pay: "part" })).toBe(2);
  });
  it("sorts, sums and exports", () => {
    expect(sortRows(rows, { key: "outstanding", dir: -1 }).map((r) => r.ref)).toEqual([
      "R1",
      "R2",
      "R3",
    ]);
    expect(sheetTotals(rows)["EGP"]).toEqual({ due: 3000, paid: 1400, outstanding: 1600, n: 3 });
    const csv = sheetCsv(rows);
    expect(csv.startsWith("﻿رقم الحجز,")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).toContain("R2,تأشيرات,أحمد");
  });
});
