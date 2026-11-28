import { describe, expect, it } from "vitest";
import {
  addTypes,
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
