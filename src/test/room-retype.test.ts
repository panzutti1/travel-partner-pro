// Changing a room's type from the rooming sheet: the room moves to the new type (as its last room) with its
// names and guests, and the later rooms of the old type move up one.
import { describe, expect, it } from "vitest";
import { retypeRoomIn, type RoomPick } from "@/features/new-booking/model";

const rooms: RoomPick[] = [
  { id: "dbl", name: "دبل", code: "DBL", occupancy: 2, qty: 3 },
  { id: "tpl", name: "تربل", code: "TPL", occupancy: 3, qty: 1 },
];
const info = {
  "dbl#1": { name: "أ", phone: "", notes: "" },
  "dbl#2": { name: "ب", phone: "", notes: "n" },
  "dbl#3": { name: "ج", phone: "", notes: "" },
  "tpl#1": { name: "د", phone: "", notes: "" },
};
const assign = { 1: "dbl#1", 2: "dbl#2", 3: "dbl#3", 4: "tpl#1" };

describe("retypeRoomIn", () => {
  it("moves the room to the new type and renumbers the old one", () => {
    const r = retypeRoomIn(rooms, info, assign, "dbl#2", "tpl")!;
    expect(r.rooms.map((x) => x.qty)).toEqual([2, 2]);
    expect(r.roomInfo["tpl#2"]).toEqual({ name: "ب", phone: "", notes: "n" }); // came with its details
    expect(r.roomInfo["dbl#2"]?.name).toBe("ج"); // the later double moved up
    expect(r.roomInfo["dbl#3"]).toBeUndefined();
    expect(r.assign).toEqual({ 1: "dbl#1", 2: "tpl#2", 3: "dbl#2", 4: "tpl#1" });
  });

  it("carries the hotel notes of a booked line along", () => {
    const r = retypeRoomIn(rooms, info, assign, "dbl#1", "tpl", { "dbl#1": "سرير إضافي", "dbl#2": "دور عالي" })!;
    expect(r.roomNotes).toEqual({ "tpl#2": "سرير إضافي", "dbl#1": "دور عالي" });
  });

  it("does nothing for the same or an unknown type", () => {
    expect(retypeRoomIn(rooms, info, assign, "dbl#1", "dbl")).toBeNull();
    expect(retypeRoomIn(rooms, info, assign, "dbl#1", "nope")).toBeNull();
  });
});
