// «شيت التسكين» of an outside hotel (owner 2026-11-22): every room of every period on one sheet — receiver, phone,
// note, its own dates, «إلغاء الغرفة» — like a contracted hotel. A room is a slot `${room line key}#${n}` (n from 1).
// Children stay on the room line (they are priced there), so a moved / cancelled room takes its children with it.
import { nextKey, type ExternalHotelLine, type ExtRoom, type Pax, type RoomInfo } from "./model";

export const extSlot = (key: number, n: number) => `${key}#${n}`;

export type ExtSlot = { slot: string; key: number; n: number; room: string; k: number };

/** The rooms of a period, one entry per room, in sheet order. */
export function extSlots(l: Pick<ExternalHotelLine, "rooms">): ExtSlot[] {
  const out: ExtSlot[] = [];
  for (const r of l.rooms)
    for (let n = 1; n <= r.qty; n++)
      out.push({ slot: extSlot(r.key, n), key: r.key, n, room: r.room.trim(), k: out.length });
  return out;
}

const blank: RoomInfo = { name: "", phone: "", notes: "" };
const has = (i: RoomInfo | undefined) =>
  Boolean(i && (i.name.trim() || i.phone.trim() || i.notes.trim()));

/** What was typed, per existing room (empty rooms left out): to tell whether the sheet changed. */
export function extNamesSig(l: Pick<ExternalHotelLine, "rooms" | "roomInfo">): string {
  return JSON.stringify(
    extSlots(l)
      .map((s) => [s.slot, l.roomInfo?.[s.slot]])
      .filter(([, i]) => has(i as RoomInfo | undefined))
      .map(([s, i]) => {
        const x = i as RoomInfo;
        return [s, x.name.trim(), x.phone.trim(), x.notes.trim()];
      }),
  );
}
export const extHasNames = (l: Pick<ExternalHotelLine, "rooms" | "roomInfo">) =>
  extSlots(l).some((s) => has(l.roomInfo?.[s.slot]));

/** One slot gone: later rooms of its line move up one (their names too). */
function dropSlot(
  rooms: readonly ExtRoom[],
  info: Record<string, RoomInfo> | undefined,
  slot: string,
): { rooms: ExtRoom[]; roomInfo: Record<string, RoomInfo> } {
  const [k = 0, n = 0] = slot.split("#").map(Number);
  const roomInfo: Record<string, RoomInfo> = {};
  for (const [s, v] of Object.entries(info ?? {})) {
    const [rk = 0, rn = 0] = s.split("#").map(Number);
    if (rk === k && rn === n) continue;
    roomInfo[rk === k && rn > n ? extSlot(rk, rn - 1) : s] = v;
  }
  const next: ExtRoom[] = [];
  for (const r of rooms) {
    if (r.key !== k) {
      next.push(r);
      continue;
    }
    if (r.qty <= 1) continue; // the line has no room left
    next.push({
      ...r,
      qty: r.qty - 1,
      ...(r.children ? { children: r.children.filter((_, i) => i !== n - 1) } : {}),
    });
  }
  return { rooms: next, roomInfo };
}

/**
 * A room's type changed on the sheet (an outside hotel's types are free text): a line of one room is renamed; a room
 * of a longer line leaves it (later rooms move up) and becomes a one-room line of the new type right after it, with
 * its receiver and children — its prices are left empty, they belong to the new type.
 */
export function retypeExtRoom(
  l: ExternalHotelLine,
  slot: string,
  roomName: string,
  key: number = nextKey(),
): ExternalHotelLine {
  const name = roomName.trim();
  const [k = 0, n = 0] = slot.split("#").map(Number);
  const r = l.rooms.find((x) => x.key === k);
  if (!name || !r || r.room.trim() === name) return l;
  // one room, or rooms whose type isn't written yet: the whole line takes the type
  if (r.qty <= 1 || !r.room.trim())
    return { ...l, rooms: l.rooms.map((x) => (x.key === k ? { ...x, room: name } : x)) };
  const kids = r.children?.[n - 1];
  const info = l.roomInfo?.[slot];
  const dropped = dropSlot(l.rooms, l.roomInfo, slot);
  const fresh: ExtRoom = { key, room: name, qty: 1, cost: "", sell: "", ...(kids ? { children: [kids] } : {}) };
  const at = dropped.rooms.findIndex((x) => x.key === k);
  const rooms = [...dropped.rooms.slice(0, at + 1), fresh, ...dropped.rooms.slice(at + 1)];
  const roomInfo = { ...dropped.roomInfo, ...(info ? { [extSlot(key, 1)]: info } : {}) };
  return { ...l, rooms, roomInfo };
}

/** «إلغاء الغرفة»: the room goes (with its children), later rooms of its type move up one. */
export function removeExtRoom(l: ExternalHotelLine, slot: string): ExternalHotelLine {
  const { rooms, roomInfo } = dropSlot(l.rooms, l.roomInfo, slot);
  return { ...l, rooms, roomInfo };
}

const sameRoom = (a: ExtRoom, b: ExtRoom) =>
  a.room.trim() === b.room.trim() &&
  a.cost === b.cost &&
  a.sell === b.sell &&
  (a.costWeekend ?? "") === (b.costWeekend ?? "") &&
  (a.sellWeekend ?? "") === (b.sellWeekend ?? "");

/**
 * A room's own dates changed on the sheet: it moves to the period with those dates (a new period when there is
 * none), keeping its room type, price, receiver and children. A period left with no room is dropped.
 */
export function moveExtRoom(
  lines: readonly ExternalHotelLine[],
  key: number,
  slot: string,
  checkIn: string,
  checkOut: string,
): { lines: ExternalHotelLine[]; moved: boolean; issues: string[] } {
  const src = lines.find((l) => l.key === key);
  const [rk = 0, rn = 0] = slot.split("#").map(Number);
  const room = src?.rooms.find((r) => r.key === rk);
  const same = { lines: [...lines], moved: false, issues: [] as string[] };
  if (!src || !room || rn < 1 || rn > room.qty) return same;
  if (checkIn === src.checkIn && checkOut === src.checkOut) return same;
  if (!checkIn || !checkOut || checkOut <= checkIn)
    return { ...same, issues: ["تاريخ خروج الغرفة لازم يكون بعد دخولها"] };

  const info = src.roomInfo?.[slot];
  const kids = room.children?.[rn - 1];
  const unit: ExtRoom = {
    key: nextKey(),
    room: room.room,
    qty: 1,
    cost: room.cost,
    sell: room.sell,
    ...(room.costWeekend ? { costWeekend: room.costWeekend } : {}),
    ...(room.sellWeekend ? { sellWeekend: room.sellWeekend } : {}),
    ...(kids && kids.length ? { children: [kids] } : {}),
  };
  const gone = dropSlot(src.rooms, src.roomInfo, slot);
  const rest = lines.map((l) =>
    l.key === src.key ? { ...l, rooms: gone.rooms, roomInfo: gone.roomInfo } : l,
  );

  let target = rest.find((l) => l.key !== key && l.checkIn === checkIn && l.checkOut === checkOut);
  let out: ExternalHotelLine[];
  if (target) {
    const match = target.rooms.find((r) => sameRoom(r, unit));
    let rooms: ExtRoom[];
    let at: string;
    if (match) {
      const qty = match.qty + 1;
      const children = kids?.length
        ? [...Array.from({ length: match.qty }, (_, i) => match.children?.[i] ?? []), kids]
        : match.children;
      rooms = target.rooms.map((r) =>
        r.key === match.key ? { ...r, qty, ...(children ? { children } : {}) } : r,
      );
      at = extSlot(match.key, qty);
    } else {
      rooms = [...target.rooms, unit];
      at = extSlot(unit.key, 1);
    }
    const t = target;
    const moved: ExternalHotelLine = {
      ...t,
      rooms,
      roomInfo: { ...t.roomInfo, ...(has(info) ? { [at]: info! } : {}) },
    };
    out = rest.map((l) => (l.key === t.key ? moved : l));
  } else {
    const {
      addons: _a,
      roomInfo: _r,
      rooms: _rooms,
      supplierConfirmed: _c,
      confirmationNo: _n,
      ...base
    } = src;
    target = {
      ...base,
      key: nextKey(),
      checkIn,
      checkOut,
      rooms: [unit],
      roomInfo: has(info) ? { [extSlot(unit.key, 1)]: info! } : {},
      periodOf: src.periodOf ?? src.key,
    };
    out = [...rest, target];
  }
  return { lines: out.filter((l) => l.rooms.length > 0), moved: true, issues: [] };
}

/** What `hotel_booking_rooming_import` gets: one entry per room line, names in room order (`ids` = the booked rooms' ids). */
export function extRoomingLines(
  l: Pick<ExternalHotelLine, "rooms" | "roomInfo">,
  ids: readonly string[],
) {
  return l.rooms.flatMap((r, i) => {
    const id = ids[i];
    if (!id) return [];
    const at = (n: number) => l.roomInfo?.[extSlot(r.key, n)] ?? blank;
    const col = (f: keyof RoomInfo, max: number) =>
      Array.from({ length: r.qty }, (_, j) =>
        at(j + 1)
          [f].trim()
          .slice(0, max),
      );
    return [
      {
        room_type_id: id,
        names: col("name", 120),
        phones: col("phone", 40),
        notes: col("notes", 200),
      },
    ];
  });
}

/** The sheet of a booked outside hotel, read back (`ext_rooms`: arrays in room-line order). */
export function extInfoFromRooms(
  rooms: readonly ExtRoom[],
  booked:
    | readonly {
        guest_names?: (string | null)[] | null;
        guest_phones?: (string | null)[] | null;
        guest_notes?: (string | null)[] | null;
      }[]
    | null
    | undefined,
): Record<string, RoomInfo> {
  const out: Record<string, RoomInfo> = {};
  rooms.forEach((r, i) => {
    const b = booked?.[i];
    for (let n = 1; n <= r.qty; n++) {
      const info = {
        name: (b?.guest_names?.[n - 1] ?? "").trim(),
        phone: (b?.guest_phones?.[n - 1] ?? "").trim(),
        notes: (b?.guest_notes?.[n - 1] ?? "").trim(),
      };
      if (has(info)) out[extSlot(r.key, n)] = info;
    }
  });
  return out;
}

/** An outside room's children (ages kept on its room line) as the sheet's child rows (owner 2026-11-25). */
export function extKidsOf(l: Pick<ExternalHotelLine, "rooms">, slot: string): Pax[] {
  const [k = 0, n = 0] = slot.split("#").map(Number);
  const ages = l.rooms.find((r) => r.key === k)?.children?.[n - 1] ?? [];
  return ages.map((a, j) => ({
    key: j,
    name: "",
    phone: "",
    type: "child" as const,
    age: Number.isFinite(a) ? String(a) : "",
  }));
}

/**
 * − / + / an age typed on the sheet for an outside room: its room line's ages change (they are priced there).
 * A new child has no age yet (NaN) until it is typed — booking waits for it.
 */
export function extKidsChange<L extends Pick<ExternalHotelLine, "rooms">>(
  l: L,
  slot: string,
  c: { add?: true; remove?: number; age?: [number, string] },
): L {
  const [k = 0, n = 0] = slot.split("#").map(Number);
  return {
    ...l,
    rooms: l.rooms.map((r) => {
      if (r.key !== k || n < 1 || n > r.qty) return r;
      const units = Array.from({ length: r.qty }, (_, i) => [...(r.children?.[i] ?? [])]);
      const mine = units[n - 1]!;
      if (c.add) mine.push(Number.NaN);
      if (c.remove !== undefined) mine.splice(c.remove, 1);
      if (c.age) {
        const v = c.age[1].trim();
        mine[c.age[0]] = v === "" ? Number.NaN : Number(v);
      }
      return { ...r, children: units };
    }),
  };
}
