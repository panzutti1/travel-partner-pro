import { describe, expect, it } from "vitest";
import { extKidsChange, extKidsOf } from "@/features/new-booking/ext-rooming";
import { emptyExternal } from "@/features/new-booking/HotelLineCard";
import { firstProblem, newPax, type ExternalHotelLine } from "@/features/new-booking/model";
import { exactHotel, hotelMatches } from "@/features/new-booking/HotelNamePick";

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

  it("the hotel's name is typed: a registered one is offered / picked, any other is a new hotel (owner 2026-11-27)", () => {
    const hotels = [
      { id: "1", name: "فندق النيل فيو", city: "الأقصر", address: "" },
      { id: "2", name: "Steigenberger Nile Palace", city: "الأقصر", address: "" },
      { id: "3", name: "سونستا", city: "القاهرة", address: "" },
    ];
    expect(hotelMatches(hotels, "النيل").map((h) => h.id)).toEqual(["1"]);
    expect(hotelMatches(hotels, "الاقصر").map((h) => h.id)).toEqual(["1", "2"]);
    expect(hotelMatches(hotels, "")).toEqual([]);
    expect(exactHotel(hotels, "فندق النيل فيو ")?.id).toBe("1");
    expect(exactHotel(hotels, "فندق جديد خالص")).toBeNull();

    const customer = { mode: "existing", id: "c1", name: "سارة", phone: "01001112233" } as const;
    const pax = [newPax({ name: "سارة", phone: "01001112233" })];
    const fresh: ExternalHotelLine = { ...line(), hotelId: "", hotelName: "", contactPhone: "" };
    expect(firstProblem(customer, pax, [fresh])).toContain("اكتب اسم الفندق");
    const named = { ...fresh, hotelName: "فندق جديد خالص" };
    expect(firstProblem(customer, pax, [named])).toContain("تليفون التواصل");
    expect(firstProblem(customer, pax, [{ ...named, contactPhone: "0100 765 4321" }])).toBeNull();
  });
});

describe("outside hotel sheet before the room type is written (owner 2026-11-28)", () => {
  it("the draft sheet lists untyped rooms, and picking a type names the whole untyped line", async () => {
    const { emptyExternal } = await import("@/features/new-booking/HotelLineCard");
    const { draftGroupViews } = await import("@/features/new-booking/model");
    const { retypeExtRoom, extSlots } = await import("@/features/new-booking/ext-rooming");
    const l = {
      ...emptyExternal(9, { checkIn: "2026-12-06", checkOut: "2026-12-08" }),
      hotelName: "Sea View",
      rooms: [{ key: 1, room: "", qty: 2, cost: "", sell: "" }],
    };
    const views = draftGroupViews([l], [], () => "", "عميل");
    expect(views).toHaveLength(1);
    expect(views[0]!.rooms[0]!.qty).toBe(2);
    const typed = retypeExtRoom(l, extSlots(l)[1]!.slot, "دبل");
    expect(typed.rooms.map((r) => [r.room, r.qty])).toEqual([["دبل", 2]]);
  });
});
