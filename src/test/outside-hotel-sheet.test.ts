import { describe, expect, it } from "vitest";
import { extKidsChange, extKidsOf } from "@/features/new-booking/ext-rooming";
import { emptyExternal } from "@/features/new-booking/HotelLineCard";
import { firstProblem, newPax, type ExternalHotelLine } from "@/features/new-booking/model";
import { newHotelProblem } from "@/features/new-booking/NewHotelDialog";

const line = (): ExternalHotelLine => ({
  ...emptyExternal(1, { checkIn: "2026-12-03", checkOut: "2026-12-06" }),
  hotelId: "h",
  hotelName: "Nile View",
  rooms: [{ key: 7, room: "دبل", qty: 2, cost: "800", sell: "1100" }],
});

describe("outside hotel: the sheet like a contracted hotel (owner 2026-11-25)", () => {
  it("children are added per room on the sheet and need an age before booking", () => {
    let l = extKidsChange(line(), "7#2", { add: true });
    expect(l.rooms[0]!.children).toHaveLength(2);
    expect(l.rooms[0]!.children![0]).toEqual([]);
    expect(Number.isNaN(l.rooms[0]!.children![1]![0])).toBe(true);
    expect(extKidsOf(l, "7#2").map((k) => k.age)).toEqual([""]);
    const customer = { mode: "existing", id: "c1", name: "سارة", phone: "01001112233" } as const;
    const pax = [newPax({ name: "سارة", phone: "01001112233" })];
    expect(firstProblem(customer, pax, [l]) ?? "").toContain("اكتب سن كل طفل");
    l = extKidsChange(l, "7#2", { age: [0, "6"] });
    expect(extKidsOf(l, "7#2").map((k) => k.age)).toEqual(["6"]);
    l = extKidsChange(l, "7#2", { remove: 0 });
    expect(l.rooms[0]!.children![1]).toEqual([]);
  });

  it("a room outside the line is left alone", () => {
    const l = line();
    expect(extKidsChange(l, "7#3", { add: true }).rooms[0]!.children).toBeUndefined();
    expect(extKidsChange(l, "9#1", { add: true }).rooms).toEqual(l.rooms);
  });

  it("«فندق جديد» needs a name; phone and email only when typed must be right", () => {
    expect(newHotelProblem({ name: " ", phone: "", email: "" })).toBe("اكتب اسم الفندق");
    expect(newHotelProblem({ name: "Nile View", phone: "", email: "" })).toBe("");
    expect(newHotelProblem({ name: "Nile View", phone: "12", email: "" })).toContain("تليفون");
    expect(newHotelProblem({ name: "Nile View", phone: "0100 765 4321", email: "x@" })).toContain(
      "إيميل",
    );
  });
});
