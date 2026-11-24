import { describe, expect, it } from "vitest";
import {
  extHasNames,
  extNamesSig,
  extRoomingLines,
  extSlot,
  extSlots,
  moveExtRoom,
  removeExtRoom,
  retypeExtRoom,
} from "@/features/new-booking/ext-rooming";
import type { ExternalHotelLine } from "@/features/new-booking/model";

const line = (
  key: number,
  ci: string,
  co: string,
  rooms: ExternalHotelLine["rooms"],
  roomInfo = {},
) =>
  ({
    key,
    type: "external_hotel",
    channel: "intermediary",
    hotelId: "",
    hotelName: "ماونتن فيو",
    city: "",
    address: "",
    checkIn: ci,
    checkOut: co,
    meal: "BB",
    rooms,
    supplierId: "s1",
    currency: "EGP",
    pax: null,
    roomInfo,
  }) as ExternalHotelLine;
const dbl = (key: number, qty: number, children?: number[][]) => ({
  key,
  room: "دبل",
  qty,
  cost: "1500",
  sell: "2000",
  ...(children ? { children } : {}),
});
const i = (name: string, phone = "", notes = "") => ({ name, phone, notes });

describe("outside hotel rooming sheet", () => {
  it("lists one slot per room, in order", () => {
    const l = line(1, "2026-12-01", "2026-12-03", [dbl(10, 2), { ...dbl(11, 1), room: "سويت" }]);
    expect(extSlots(l).map((s) => [s.slot, s.room, s.k])).toEqual([
      ["10#1", "دبل", 0],
      ["10#2", "دبل", 1],
      ["11#1", "سويت", 2],
    ]);
  });

  it("cancelling a room moves the later ones up (names and children with them)", () => {
    const l = line(1, "2026-12-01", "2026-12-03", [dbl(10, 3, [[], [5], [7]])], {
      "10#1": i("أحمد"),
      "10#2": i("منى"),
      "10#3": i("سمير", "010"),
    });
    const r = removeExtRoom(l, "10#2");
    expect(r.rooms[0]).toMatchObject({ qty: 2, children: [[], [7]] });
    expect(r.roomInfo).toEqual({ "10#1": i("أحمد"), "10#2": i("سمير", "010") });
    // a line with one room left disappears
    expect(
      removeExtRoom(line(1, "a", "b", [dbl(10, 1), dbl(11, 1)]), "10#1").rooms.map((x) => x.key),
    ).toEqual([11]);
  });

  it("moving a room to other dates joins the period with those dates, with its receiver and price", () => {
    const a = line(1, "2026-12-01", "2026-12-03", [dbl(10, 2)], {
      "10#1": i("أحمد"),
      "10#2": i("منى"),
    });
    const b = line(2, "2026-12-03", "2026-12-05", [dbl(20, 1)], { "20#1": i("سمير") });
    const r = moveExtRoom([a, b], 1, "10#2", "2026-12-03", "2026-12-05");
    expect(r.moved).toBe(true);
    const [na, nb] = r.lines;
    expect(na!.rooms[0]!.qty).toBe(1);
    expect(na!.roomInfo).toEqual({ "10#1": i("أحمد") });
    expect(nb!.rooms).toHaveLength(1);
    expect(nb!.rooms[0]).toMatchObject({ key: 20, qty: 2 });
    expect(nb!.roomInfo).toEqual({ "20#1": i("سمير"), "20#2": i("منى") });
  });

  it("moving a room to dates nobody has opens a new period; the emptied period is dropped", () => {
    const a = line(1, "2026-12-01", "2026-12-03", [dbl(10, 1, [[4]])], {
      "10#1": i("أحمد", "010"),
    });
    const r = moveExtRoom([a], 1, "10#1", "2026-12-10", "2026-12-12");
    expect(r.lines).toHaveLength(1);
    const n = r.lines[0]!;
    expect([n.checkIn, n.checkOut, n.hotelName, n.supplierId]).toEqual([
      "2026-12-10",
      "2026-12-12",
      "ماونتن فيو",
      "s1",
    ]);
    expect(n.rooms[0]).toMatchObject({
      room: "دبل",
      qty: 1,
      cost: "1500",
      sell: "2000",
      children: [[4]],
    });
    expect(n.roomInfo).toEqual({ [extSlot(n.rooms[0]!.key, 1)]: i("أحمد", "010") });
  });

  it("bad dates move nothing", () => {
    const a = line(1, "2026-12-01", "2026-12-03", [dbl(10, 2)]);
    const r = moveExtRoom([a], 1, "10#1", "2026-12-05", "2026-12-04");
    expect(r.moved).toBe(false);
    expect(r.issues).toHaveLength(1);
    expect(moveExtRoom([a], 1, "10#1", "2026-12-01", "2026-12-03").moved).toBe(false);
  });

  it("the import gets names / phones / notes per room line in room order, and detects changes", () => {
    const l = line(1, "a", "b", [dbl(10, 2), { ...dbl(11, 1), room: "سويت" }], {
      "10#2": i("منى", "010", "دور عالي"),
      "11#1": i("سمير"),
    });
    expect(extRoomingLines(l, ["id1", "id2"])).toEqual([
      { room_type_id: "id1", names: ["", "منى"], phones: ["", "010"], notes: ["", "دور عالي"] },
      { room_type_id: "id2", names: ["سمير"], phones: [""], notes: [""] },
    ]);
    expect(extRoomingLines(l, ["id1"])).toHaveLength(1);
    expect(extHasNames(l)).toBe(true);
    expect(extHasNames(line(1, "a", "b", [dbl(10, 1)]))).toBe(false);
    expect(extNamesSig(l)).not.toBe(
      extNamesSig({ ...l, roomInfo: { ...l.roomInfo, "10#1": i("جديد") } }),
    );
    // a name typed for a room that no longer exists does not count
    expect(extNamesSig({ ...l, rooms: [dbl(10, 1)] })).toBe(
      extNamesSig(line(1, "a", "b", [dbl(10, 1)], {})),
    );
  });
});

describe("outside hotel names reach the booking", () => {
  it("the sheet is read back from a booked outside hotel (ext_rooms), per room line", async () => {
    const { lineFromDetail } = await import("@/features/new-booking/amend");
    const d = {
      kind: "service",
      reservation_id: "r",
      check_in: "2026-12-01",
      check_out: "2026-12-03",
      currency: "EGP",
      service: {
        kind: "hotel",
        supplier: { id: "s1" },
        details: {
          channel: "intermediary",
          hotel_name: "ماونتن فيو",
          room_lines: [
            { room: "دبل", qty: 2, cost_night: 1500, sell_night: 2000 },
            { room: "سويت", qty: 1, cost_night: 3000, sell_night: 4000 },
          ],
        },
      },
      ext_rooms: [
        { guest_names: ["أحمد", ""], guest_phones: ["010", ""], guest_notes: [] },
        { guest_names: ["منى"], guest_phones: [], guest_notes: ["دور عالي"] },
      ],
    } as never;
    const l = lineFromDetail(d, [], {}) as ExternalHotelLine;
    const [a, b] = l.rooms;
    expect(l.roomInfo).toEqual({
      [extSlot(a!.key, 1)]: { name: "أحمد", phone: "010", notes: "" },
      [extSlot(b!.key, 1)]: { name: "منى", phone: "", notes: "دور عالي" },
    });
    // what the sheet saves is what was read, untouched
    expect(extRoomingLines(l, ["i1", "i2"])[0]).toMatchObject({
      names: ["أحمد", ""],
      phones: ["010", ""],
    });
  });
});

describe("retypeExtRoom", () => {
  const two = line(
    1,
    "2026-12-01",
    "2026-12-03",
    [{ key: 1, room: "دبل", qty: 2, cost: "1000", sell: "1200" }],
    { "1#1": { name: "أ", phone: "", notes: "" }, "1#2": { name: "ب", phone: "", notes: "x" } },
  );

  it("renames a one-room line in place", () => {
    const one = line(1, "2026-12-01", "2026-12-03", [{ key: 1, room: "دبل", qty: 1, cost: "1", sell: "2" }]);
    const r = retypeExtRoom(one, "1#1", "تربل", 9);
    expect(r.rooms).toEqual([{ key: 1, room: "تربل", qty: 1, cost: "1", sell: "2" }]);
  });

  it("splits a room off a longer line with its receiver and no prices", () => {
    const r = retypeExtRoom(two, "1#1", "تربل", 9);
    expect(r.rooms.map((x) => [x.key, x.room, x.qty])).toEqual([
      [1, "دبل", 1],
      [9, "تربل", 1],
    ]);
    expect(r.rooms[1]).toMatchObject({ cost: "", sell: "" });
    expect(r.roomInfo?.["9#1"]?.name).toBe("أ");
    expect(r.roomInfo?.["1#1"]?.name).toBe("ب"); // the later double moved up
  });

  it("does nothing for the same type or an empty name", () => {
    expect(retypeExtRoom(two, "1#1", "دبل", 9)).toBe(two);
    expect(retypeExtRoom(two, "1#1", "  ", 9)).toBe(two);
  });
});
