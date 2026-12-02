import { describe, expect, it } from "vitest";
import {
  addTypes,
  bookingsOfDay,
  bookingsOnDay,
  roomTypeCounts,
  typesText,
  type InHouseBooking,
} from "@/features/inhouse/model";

describe("in-house room types instead of guests (owner 2026-11-29)", () => {
  it("reads contracted codes and outside text, children are not rooms", () => {
    expect([...roomTypeCounts("DBL ×3، SGL ×2، TBL ×1")]).toEqual([
      ["دبل", 3],
      ["سنجل", 2],
      ["تريبل", 1],
    ]);
    expect([...roomTypeCounts("1 دبل + 2 طفل")]).toEqual([["دبل", 1]]);
  });
  it("adds the bookings of a day and writes them in order", () => {
    const b = (room_types: string, check_in: string, check_out: string) =>
      ({ room_types, check_in, check_out, out_date: null, op_status: "in_house" }) as InHouseBooking;
    const rows = [b("DBL ×4", "2026-11-24", "2026-11-26"), b("TBL ×1، SGL ×1", "2026-11-23", "2026-11-25"), b("DBL ×2", "2026-11-25", "2026-11-27")];
    expect(typesText(addTypes(bookingsOnDay(rows, "2026-11-24")))).toBe("١ سنجل · ٤ دبل · ١ تريبل");
    expect(bookingsOnDay(rows, "2026-11-26")).toHaveLength(1);
  });
});

describe("a day in the calendar shows that day only (owner 2026-12-02)", () => {
  const b = (ref: string, check_in: string, check_out: string, op_status = "in_house") =>
    ({ ref, room_types: "DBL ×1", check_in, check_out, out_date: null, op_status }) as unknown as InHouseBooking;
  const rows = [
    b("old", "2026-12-01", "2026-12-05", "checked_out"),
    b("stay", "2026-12-10", "2026-12-16"),
    b("arrive", "2026-12-14", "2026-12-17"),
    b("leave", "2026-12-11", "2026-12-14"),
    b("later", "2026-12-15", "2026-12-18"),
    b("noshow-old", "2026-12-03", "2026-12-06", "no_show"),
    b("noshow-today", "2026-12-14", "2026-12-16", "no_show"),
  ];
  it("keeps staying, arriving and leaving that day — nothing before or after", () => {
    expect(bookingsOfDay(rows, "2026-12-14").map((r) => r.ref)).toEqual([
      "stay",
      "arrive",
      "leave",
      "noshow-today",
    ]);
    expect(bookingsOfDay(rows, "2026-12-15").map((r) => r.ref)).toEqual(["stay", "arrive", "later"]);
  });
});
