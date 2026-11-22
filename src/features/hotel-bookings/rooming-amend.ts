// The rooming sheet changing the booking itself (owner 2026-11-19): new dates for a whole period and rooms
// on another room type of the hotel become a hotel amendment (same rules as «عدّل الفندق»).
import { importRoomingList, quoteHotel, type BookingDetail } from "./api";
import type { HotelLine } from "@/features/new-booking/model";
import { typeLabel, type ExtRetype, type RoomingPlan, type retypedRooms } from "./rooming";
import { roomsFromAmend, roomsFromQuote, type PricePeriod } from "./sheet-pricing";

/** Night prices the agent typed for a room type that is new to an outside booking. */
export type NewTypePrice = {
  cost: string;
  sell: string;
  costWeekend?: string;
  sellWeekend?: string;
};

export const REASON = "تغيير تواريخ من شيت التسكين";

type ContractedRoom = {
  room_type_id: string;
  qty: number;
  guest_names: string[];
  guest_phones: string[];
  guest_notes: string[];
  children: number[][];
  sell_unit?: number;
};

/** The rooms of a contracted booking as the amendment sends them (names / phones / notes of the sheet, extras added). */
export function contractedRooms(
  v: BookingDetail,
  plan: RoomingPlan,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
  /** the customer's sheet is the whole list: rooms nobody is in leave the booking (owner 2026-11-22) */
  dropEmpty = false,
): ContractedRoom[] {
  const rooms = retyped?.length
    ? retyped
    : v.rooms.map((r) => {
        const l = plan.lines.find((x) => x.room_type_id === r.room_type_id);
        const qty = Math.max(r.qty, l?.names.length ?? 0);
        const pad = <T>(a: readonly T[] | undefined, e: T) =>
          Array.from({ length: qty }, (_, i) => a?.[i] ?? e);
        return {
          room_type_id: r.room_type_id,
          qty,
          guest_names: pad(l?.names ?? r.guest_names, ""),
          guest_phones: pad(l?.phones ?? r.guest_phones, ""),
          guest_notes: pad(l?.notes ?? r.guest_notes, ""),
          children: pad(l?.children ?? r.child_ages, [] as number[]),
        };
      });
  const all = rooms.map((r) => ({ ...r }));
  for (const a of added) {
    const r = all.find((x) => x.room_type_id === a.typeId);
    if (r) {
      r.qty += 1;
      r.guest_names = [...r.guest_names, a.name];
      r.guest_phones = [...r.guest_phones, a.phone];
      r.guest_notes = [...r.guest_notes, a.notes];
      r.children = [...r.children, []];
    } else
      all.push({
        room_type_id: a.typeId,
        qty: 1,
        guest_names: [a.name],
        guest_phones: [a.phone],
        guest_notes: [a.notes],
        children: [[]],
      });
  }
  if (!dropEmpty) return all;
  const kept = all
    .map((r) => {
      const idx = r.guest_names.flatMap((n, i) => (n.trim() ? [i] : []));
      return {
        ...r,
        qty: idx.length,
        guest_names: idx.map((i) => r.guest_names[i] ?? ""),
        guest_phones: idx.map((i) => r.guest_phones[i] ?? ""),
        guest_notes: idx.map((i) => r.guest_notes[i] ?? ""),
        children: idx.map((i) => r.children[i] ?? []),
      };
    })
    .filter((r) => r.qty > 0);
  // a sheet with no names at all never empties the booking
  return kept.length ? kept : all;
}

/** Booked rooms the sheet leaves without anybody, by room type (contracted hotels). */
export function emptyRooms(
  v: BookingDetail,
  plan: RoomingPlan,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
): { typeId: string; label: string; count: number }[] {
  if (v.kind !== "hotel") return [];
  const rooms = contractedRooms(v, plan, retyped, added);
  if (!rooms.some((r) => r.guest_names.some((n) => n.trim()))) return [];
  return rooms
    .map((r) => {
      const b = v.rooms.find((x) => x.room_type_id === r.room_type_id);
      return {
        typeId: r.room_type_id,
        label: b ? typeLabel(b) : "",
        count: r.guest_names.slice(0, r.qty).filter((n) => !n.trim()).length,
      };
    })
    .filter((r) => r.count > 0);
}

/** Rooms of a contracted amendment that have no selling price on the new dates (the agent types it). */
export async function unpricedRooms(
  v: BookingDetail,
  plan: RoomingPlan,
  ci: string,
  co: string,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
): Promise<{ typeId: string; name: string }[]> {
  if (v.kind !== "hotel") return [];
  const { amendQuote } = await import("@/features/new-booking/api");
  const rooms = contractedRooms(v, plan, retyped, added);
  const q = await amendQuote(v.reservation_id, {
    check_in: ci,
    check_out: co,
    meal_plan: v.meal_plan,
    rooms: rooms.map((r) => ({ room_type_id: r.room_type_id, qty: r.qty })),
  });
  return Object.values(q.rooms)
    .filter((x) => !x.complete)
    .map((x) => ({ typeId: x.room_type_id, name: x.name }));
}

/**
 * A contracted amendment as a priced period for «الأسعار» (owner 2026-11-22): every room type of the period
 * after the change with its list price for the stay, its minimum, and whether it has a selling price at all.
 */
export async function amendPricePeriod(
  v: BookingDetail,
  plan: RoomingPlan,
  ci: string,
  co: string,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
  dropEmpty = false,
): Promise<PricePeriod | null> {
  if (v.kind !== "hotel") return null;
  const { amendQuote } = await import("@/features/new-booking/api");
  const rooms = contractedRooms(v, plan, retyped, added, dropEmpty);
  const q = await amendQuote(v.reservation_id, {
    check_in: ci,
    check_out: co,
    meal_plan: v.meal_plan,
    rooms: rooms.map((r) => ({ room_type_id: r.room_type_id, qty: r.qty })),
  });
  const qty = new Map(rooms.map((r) => [r.room_type_id, r.qty]));
  return {
    key: v.reservation_id,
    hotel: v.hotel.name,
    checkIn: ci,
    checkOut: co,
    nights: q.nights,
    currency: v.currency,
    isNew: false,
    rooms: roomsFromAmend(q).map((r) => ({ ...r, qty: r.qty || (qty.get(r.typeId) ?? 0) })),
  };
}

/** A new period of a contracted hotel (rooms of the sheet on dates the booking doesn't have), priced today. */
export async function newPricePeriod(
  l: HotelLine,
  hotel: string,
  customer: string | null,
): Promise<PricePeriod> {
  const q = await quoteHotel({
    hotel: l.hotelId,
    checkIn: l.checkIn,
    checkOut: l.checkOut,
    meal: l.meal,
    currency: l.currency,
    customer,
  });
  return {
    key: `new:${l.key}`,
    hotel,
    checkIn: l.checkIn,
    checkOut: l.checkOut,
    nights: q.nights,
    currency: l.currency,
    isNew: true,
    rooms: roomsFromQuote(q, l.rooms),
  };
}

/** What the agent typed for the amendment: night prices for unpriced rooms, the reason for selling below the minimum. */
export type AmendOpts = {
  sellUnits?: Readonly<Record<string, number>>;
  belowReason?: string;
  /** rooms nobody is in on the customer's whole list leave the booking */
  dropEmpty?: boolean;
};

/** The period's new dates as a hotel amendment (names / phones / notes of the sheet kept). */
export async function amendDates(
  v: BookingDetail,
  plan: RoomingPlan,
  ci: string,
  co: string,
  retyped?: NonNullable<ReturnType<typeof retypedRooms>>["rooms"],
  /** rooms of the sheet beyond the booked ones (contracted): added at today's price */
  added: readonly { typeId: string; name: string; phone: string; notes: string }[] = [],
  /** outside hotel: rooms moved to another room type (a new type comes with its night prices) */
  extRetype?: { move: ExtRetype; prices: Readonly<Record<string, NewTypePrice>> },
  opts?: AmendOpts,
) {
  const { amendHotel, amendExternalHotel } = await import("@/features/new-booking/api");
  const { lineFromDetail, amendExternalPayload } = await import("@/features/new-booking/amend");
  if (v.kind === "hotel") {
    const all = contractedRooms(v, plan, retyped, added, opts?.dropEmpty).map((r) =>
      opts?.sellUnits?.[r.room_type_id] ? { ...r, sell_unit: opts.sellUnits[r.room_type_id] } : r,
    );
    await amendHotel(
      v.reservation_id,
      {
        check_in: ci,
        check_out: co,
        meal_plan: v.meal_plan,
        sell_total: null,
        rooms: all,
        ...(opts?.belowReason ? { below_reason: opts.belowReason } : {}),
      },
      [
        REASON,
        retyped?.length ? "نوع الغرف" : "",
        added.length ? "غرف زيادة" : "",
        opts?.dropEmpty ? "شيل الغرف الفاضية" : "",
      ]
        .filter(Boolean)
        .join(" / "),
    );
    return;
  }
  // outside hotel: same rules as a contracted one — extra rooms take the room line's own night prices, children
  // are priced again by the line's child policy (owner 2026-11-22: «نسخة طبق الأصل من الداخلي»)
  // selling below the minimum: the reason goes with the amendment, which then waits for the general manager
  const withReason = <T extends object>(x: T) =>
    opts?.belowReason ? { ...x, below_reason: opts.belowReason } : x;
  const line = lineFromDetail(v, [], {});
  if (line.type !== "external_hotel") return;
  if (extRetype) {
    const { nextKey } = await import("@/features/new-booking/model");
    const rooms = extRetype.move.lines.map((l) => {
      const base = l.index !== null ? line.rooms[l.index] : undefined;
      const px = extRetype.prices[l.label];
      const kids = l.slots.map((x) => x.kids);
      return {
        ...(base ?? {
          key: nextKey(),
          room: l.label,
          cost: px?.cost ?? "",
          sell: px?.sell ?? "",
          costWeekend: px?.costWeekend ?? "",
          sellWeekend: px?.sellWeekend ?? "",
        }),
        qty: l.slots.length,
        ...(kids.some((x) => x.length) || base?.children ? { children: kids } : {}),
      };
    });
    await amendExternalHotel(
      v.reservation_id,
      withReason(amendExternalPayload({ ...line, rooms, checkIn: ci, checkOut: co }, false)),
      [REASON, "نوع الغرف"].join(" / "),
    );
    // the names follow the rooms: ids come from the booking as it stands now
    const { fetchDetail } = await import("./api");
    const d = await fetchDetail(v.reservation_id);
    const ids = (d.ext_rooms ?? []).map((r) => r.room_type_id);
    if (ids.length >= extRetype.move.lines.length)
      await importRoomingList(
        v.reservation_id,
        extRetype.move.lines.map((l, i) => ({
          room_type_id: ids[i]!,
          names: l.slots.map((x) => x.name),
          phones: l.slots.map((x) => x.phone),
          notes: l.slots.map((x) => x.note),
        })),
      );
    return;
  }
  const kidsTouched = plan.lines.some((l) => l.children !== undefined);
  const grows =
    added.length > 0 || plan.lines.some((l, i) => l.names.length > (v.rooms[i]?.qty ?? 0));
  if (!grows && !kidsTouched) {
    // names first (kept by the amendment), then the dates
    await importRoomingList(v.reservation_id, plan.lines);
    await amendExternalHotel(
      v.reservation_id,
      withReason(amendExternalPayload({ ...line, checkIn: ci, checkOut: co }, false)),
      REASON,
    );
    return;
  }
  const sameShape = v.rooms.length === line.rooms.length;
  const idx = (typeId: string) => v.rooms.findIndex((r) => r.room_type_id === typeId);
  const names = plan.lines.map((l) => ({
    ...l,
    names: [...l.names],
    phones: [...l.phones],
    notes: [...l.notes],
  }));
  const rooms = line.rooms.map((r) => ({ ...r }));
  for (const l of plan.lines) {
    const i = idx(l.room_type_id);
    const r = sameShape ? rooms[i] : undefined;
    if (!r) continue;
    r.qty = Math.max(r.qty, l.names.length);
    if (l.children) r.children = Array.from({ length: r.qty }, (_, k) => l.children?.[k] ?? []);
  }
  for (const a of added) {
    const i = idx(a.typeId);
    const r = sameShape ? rooms[i] : undefined;
    if (!r) continue;
    r.qty += 1;
    if (r.children) r.children = [...r.children, []];
    const n = names.find((x) => x.room_type_id === a.typeId);
    if (n) {
      n.names.push(a.name);
      n.phones.push(a.phone);
      n.notes.push(a.notes);
    }
  }
  await amendExternalHotel(
    v.reservation_id,
    withReason(amendExternalPayload({ ...line, rooms, checkIn: ci, checkOut: co }, false)),
    [REASON, grows ? "غرف زيادة" : "", kidsTouched ? "أطفال" : ""].filter(Boolean).join(" / "),
  );
  // the names go in once the rooms exist (the children are already priced by the amendment)
  await importRoomingList(
    v.reservation_id,
    names.map(({ children: _c, ...rest }) => rest),
  );
}
