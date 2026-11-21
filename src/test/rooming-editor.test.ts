import { describe, expect, it } from "vitest";
import { planImport } from "@/features/hotel-bookings/rooming";
import { roomingRows, toParsed } from "@/features/hotel-bookings/RoomingEditor";
import type { BookingDetail } from "@/features/hotel-bookings/api";

const T = "11111111-1111-1111-1111-111111111111";
const book = {
  ref: "R-1",
  rooms: [
    {
      room_type_id: T,
      code: "DBL",
      name: "دبل",
      qty: 2,
      unit_total: 0,
      per_night: 0,
      total: 0,
      guest_names: ["أحمد", ""],
      guest_phones: ["01000000000"],
      guest_notes: [],
      child_ages: [[5], []],
    },
  ],
} as unknown as BookingDetail;

describe("rooming editor rows", () => {
  it("one row per room, keyed like the sheet", () => {
    const rows = roomingRows(book);
    expect(rows.map((r) => r.key)).toEqual([`${T}#1`, `${T}#2`]);
    expect(rows[0]).toMatchObject({ name: "أحمد", phone: "01000000000", ages: "5" });
  });
  it("untouched rows change nothing", () => {
    const plan = planImport(book.rooms, toParsed(roomingRows(book)));
    expect(plan.changed).toBe(0);
    expect(plan.issues.filter((i) => i.level === "error")).toEqual([]);
  });
  it("a typed name and a cleared child are read", () => {
    const rows = roomingRows(book);
    rows[1]!.name = "منى";
    rows[0]!.ages = "";
    const plan = planImport(book.rooms, toParsed(rows));
    expect(plan.rooms[1]!.name).toBe("منى");
    expect(plan.rooms[0]!.kids).toEqual([]);
    expect(plan.kidsChanged).toBe(1);
    expect(plan.ok).toBe(true);
  });
});
