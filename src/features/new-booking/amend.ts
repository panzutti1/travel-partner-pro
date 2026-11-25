// Editing a booked hotel with the «إنشاء حجز» card (owner, 2026-11-15): the booking turned back
// into a card line + travellers, and the card turned back into what the server needs.
import type { BookingDetail, CatalogHotel } from "@/features/hotel-bookings/api";
import { extInfoFromRooms } from "./ext-rooming";
import { policyForm, readPolicy } from "@/features/hotels/child-policy";
import {
  addonsPayload,
  childAges,
  emptyAddons,
  EXT_WEEKEND,
  extPolicyPayload,
  extRoomLine,
  hasUnits,
  newPax,
  nextKey,
  slotId,
  unitField,
  type Addons,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
  type RoomPick,
} from "./model";

type TypeInfo = { id: string; name: string; code: string; occupancy: number };

/** The booking's rooms as card rooms: every room type the hotel sells, with the booked quantities. */
export function roomsFromDetail(d: BookingDetail, types: readonly TypeInfo[]): RoomPick[] {
  const qty = new Map(d.rooms.map((r) => [r.room_type_id, r.qty]));
  const out: RoomPick[] = types.map((t) => ({ ...t, qty: qty.get(t.id) ?? 0 }));
  for (const r of d.rooms)
    if (!out.some((x) => x.id === r.room_type_id))
      out.push({ id: r.room_type_id, name: r.name, code: r.code, occupancy: 2, qty: r.qty });
  return out;
}

/** Travellers from the rooms (receivers split on « + », children by age) and where each sits. */
export function paxFromDetail(d: BookingDetail): { pax: Pax[]; assign: Record<number, string> } {
  const pax: Pax[] = [];
  const assign: Record<number, string> = {};
  if (d.kind === "hotel") {
    for (const r of d.rooms)
      for (let i = 0; i < r.qty; i++) {
        const slot = slotId(r.room_type_id, i + 1);
        (r.guest_names[i] ?? "")
          .split(" + ")
          .map((n) => n.trim())
          .filter((n) => n.length > 0)
          .forEach((name, j) => {
            const p = newPax({ name, phone: j === 0 ? (r.guest_phones?.[i] ?? "") : "" });
            pax.push(p);
            assign[p.key] = slot;
          });
        for (const age of r.child_ages?.[i] ?? []) {
          const p = newPax({ name: "طفل", type: "child", age: String(age) });
          pax.push(p);
          assign[p.key] = slot;
        }
      }
  } else {
    for (const n of d.service?.guest_names ?? [])
      if (n.trim()) pax.push(newPax({ name: n.trim() }));
  }
  if (pax.length === 0) pax.push(newPax());
  return { pax, assign };
}

/** The booking's extras and both discounts as they were booked (the cost side comes with `addons_cost`,
 *  sent to the booking team / cost viewers), so editing shows them and changes only what is typed. */
export function addonsFromDetail(d: BookingDetail): Addons {
  const a = d.addons;
  const c = d.addons_cost;
  if (!a && !c) return emptyAddons();
  const costs = c?.extras ?? [];
  const used = new Set<number>();
  const num = (v: unknown) => (v == null || Number(v) === 0 ? "" : String(Number(v)));
  const costOf = (name: string, i: number) => {
    // same position and name first, then the same name, then the same position
    const pick =
      [i, costs.findIndex((x, k) => !used.has(k) && x.name === name)].find(
        (k) => k >= 0 && !used.has(k) && costs[k]?.name === name,
      ) ?? (i < costs.length && !used.has(i) ? i : -1);
    if (pick < 0) return "";
    used.add(pick);
    return String(Number(costs[pick]?.cost) || 0);
  };
  const extras = (a?.extras ?? []).map((e, i) => ({
    key: nextKey(),
    name: e.name,
    cost: costOf(e.name, i),
    sell: String(e.sell),
  }));
  // an extra with a cost only (given free to the customer)
  costs.forEach((x, k) => {
    if (!used.has(k))
      extras.push({ key: nextKey(), name: x.name, cost: String(Number(x.cost) || 0), sell: "0" });
  });
  return {
    extras,
    customerDiscount: num(a?.customer_discount),
    supplierDiscount: num(c?.supplier_discount),
    customerDiscountReason: a?.customer_discount_reason ?? "",
    supplierDiscountReason: c?.supplier_discount_reason ?? "",
  };
}

const str = (v: unknown) => (v == null ? "" : String(v));

/** The extras / discounts an amendment sent (kept on the GM request), back as the card's addons. */
export type AddonsPayload = {
  extras?: { name: string; cost?: number; sell?: number }[];
  customer_discount?: number;
  supplier_discount?: number;
  customer_discount_reason?: string;
  supplier_discount_reason?: string;
};
export function addonsFromPayload(p: AddonsPayload): Addons {
  const n = (v: unknown) => (v == null || Number(v) === 0 ? "" : String(Number(v)));
  return {
    extras: (p.extras ?? []).map((e) => ({
      key: nextKey(),
      name: e.name,
      cost: String(Number(e.cost) || 0),
      sell: String(Number(e.sell) || 0),
    })),
    customerDiscount: n(p.customer_discount),
    supplierDiscount: n(p.supplier_discount),
    customerDiscountReason: p.customer_discount_reason ?? "",
    supplierDiscountReason: p.supplier_discount_reason ?? "",
  };
}

/** A booked hotel (contracted or outside) as the card's line. */
export function lineFromDetail(
  d: BookingDetail,
  types: readonly TypeInfo[],
  assign: Record<number, string>,
): HotelLine | ExternalHotelLine {
  if (d.kind === "hotel")
    return {
      key: nextKey(),
      type: "hotel",
      hotelId: d.hotel.id,
      checkIn: d.check_in,
      checkOut: d.check_out,
      meal: d.meal_plan ?? "",
      currency: d.currency,
      rooms: roomsFromDetail(d, types),
      assign,
      sold: "",
      quoted: { total: null, min: null, ready: false },
      addons: addonsFromDetail(d),
      // the sheet of «إنشاء حجز»: the receiver, phone and note of every room as booked
      roomMode: "each",
      roomInfo: Object.fromEntries(
        d.rooms.flatMap((r) =>
          Array.from({ length: r.qty }, (_, i) => [
            slotId(r.room_type_id, i + 1),
            {
              name: (r.guest_names[i] ?? "").trim(),
              phone: (r.guest_phones?.[i] ?? "").trim(),
              notes: (r.guest_notes?.[i] ?? "").trim(),
            },
          ]),
        ),
      ),
    };
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(det["room_lines"])
    ? (det["room_lines"] as Record<string, unknown>[])
    : [];
  const extRooms: ExternalHotelLine["rooms"] = lines.length
    ? lines.map((x) => ({
        key: nextKey(),
        room: str(x["room"]),
        qty: Number(x["qty"]) || 1,
        cost: str(x["cost_night"]),
        sell: str(x["sell_night"]),
        costWeekend: str(x["cost_weekend"]),
        sellWeekend: str(x["sell_weekend"]),
        ...(Array.isArray(x["children"])
          ? {
              children: (x["children"] as unknown[]).map((u) =>
                Array.isArray(u) ? u.map((a) => Number(a)) : [],
              ),
            }
          : {}),
      }))
    : [{ key: nextKey(), room: str(det["rooms"]), qty: 1, cost: "", sell: "" }];
  return {
    key: nextKey(),
    type: "external_hotel",
    roomInfo: extInfoFromRooms(extRooms, d.ext_rooms),
    channel: det["channel"] === "direct" ? "direct" : "intermediary",
    hotelId: str(det["hotel_id"]),
    hotelName: str(det["hotel_name"]),
    city: str(det["city"]),
    address: str(det["address"]),
    checkIn: str(det["check_in"]) || d.check_in,
    checkOut: str(det["check_out"]) || d.check_out,
    meal: str(det["meal_plan"]),
    rooms: extRooms,
    supplierId: d.service?.supplier.id ?? "",
    currency: d.currency,
    pax: null,
    weekendDays: Array.isArray(det["weekend_days"])
      ? (det["weekend_days"] as number[])
      : [...EXT_WEEKEND],
    addons: addonsFromDetail(d),
    ...(readPolicy(det["child_policy"])
      ? { childPolicy: policyForm(readPolicy(det["child_policy"])) }
      : {}),
  };
}

/**
 * Which hotel a booked hotel line is, for stacking the periods of one hotel together: a contracted hotel by
 * its id; an outside one by how it was bought (direct hotel id, or the company + the typed hotel name).
 */
export function hotelIdentity(d: Pick<BookingDetail, "kind" | "hotel" | "service">): string {
  if (d.kind === "hotel") return `h:${d.hotel.id}`;
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  const name = str(det["hotel_name"]).trim().toLowerCase();
  if (det["channel"] === "direct" && str(det["hotel_id"])) return `x:d:${str(det["hotel_id"])}`;
  return `x:i:${d.service?.supplier.id ?? ""}:${name}`;
}

/** Is the edited line another hotel (or another way of buying it)? Then it's cancel + book. */
export function isSwitch(d: BookingDetail, l: HotelLine | ExternalHotelLine) {
  if (d.kind === "hotel") return l.type !== "hotel" || l.hotelId !== d.hotel.id;
  if (l.type !== "external_hotel") return true;
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  const ch = det["channel"] === "direct" ? "direct" : "intermediary";
  if (l.channel !== ch || l.currency !== d.currency) return true;
  return ch === "direct"
    ? l.hotelId !== str(det["hotel_id"])
    : l.supplierId !== (d.service?.supplier.id ?? "");
}

/** The receiver's phone of each room: the first adult in it who has one. */
export function roomPhones(l: HotelLine, pax: readonly Pax[], typeId: string, qty: number) {
  return Array.from({ length: qty }, (_, n) =>
    l.roomMode === "one" && l.oneRoom?.phone.trim()
      ? l.oneRoom.phone.trim()
      : l.roomInfo
        ? (l.roomInfo[slotId(typeId, n + 1)]?.phone ?? "").trim()
        : (
            pax.find(
              (p) =>
                p.type === "adult" && l.assign[p.key] === slotId(typeId, n + 1) && p.phone.trim(),
            )?.phone ?? ""
          ).trim(),
  );
}

/** Notes for the hotel on each room. */
export function roomNotesOf(l: HotelLine, typeId: string, qty: number) {
  return Array.from({ length: qty }, (_, n) =>
    (
      l.roomInfo?.[slotId(typeId, n + 1)]?.notes ??
      l.roomNotes?.[slotId(typeId, n + 1)] ??
      ""
    ).trim(),
  );
}

/** Receivers of each room (adults joined with « + ») from where the travellers sit. */
export function roomNames(l: HotelLine, pax: readonly Pax[], typeId: string, qty: number) {
  return Array.from({ length: qty }, (_, n) =>
    l.roomMode === "one" && l.oneRoom?.name.trim()
      ? l.oneRoom.name.trim()
      : l.roomInfo
        ? (l.roomInfo[slotId(typeId, n + 1)]?.name ?? "").trim()
        : pax
            .filter((p) => p.type === "adult" && l.assign[p.key] === slotId(typeId, n + 1))
            .map((p) => p.name.trim())
            .filter(Boolean)
            .join(" + "),
  );
}

const num = (s: string) => {
  const v = s.trim().replace(/,/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** What `hotel_booking_amend` gets. Extras are sent only when the agent changed them. */
export function amendPayload(l: HotelLine, pax: readonly Pax[], addonsTouched: boolean) {
  return {
    check_in: l.checkIn,
    check_out: l.checkOut,
    meal_plan: l.meal,
    sell_total: hasUnits(l) ? null : num(l.sold),
    rooms: l.rooms
      .filter((r) => r.qty > 0)
      .map((r) => ({
        room_type_id: r.id,
        qty: r.qty,
        ...unitField(l, r.id),
        guest_names: roomNames(l, pax, r.id, r.qty),
        guest_phones: roomPhones(l, pax, r.id, r.qty),
        guest_notes: roomNotesOf(l, r.id, r.qty),
        children: childAges(l, pax, r.id, r.qty),
      })),
    ...(addonsTouched ? { addons: addonsPayload(l.addons) ?? { extras: [] } } : {}),
  };
}

/** What `hotel_booking_amend_external` gets. */
export function amendExternalPayload(l: ExternalHotelLine, addonsTouched: boolean) {
  return {
    check_in: l.checkIn,
    check_out: l.checkOut,
    meal_plan: l.meal,
    room_lines: l.rooms.map((r) => extRoomLine(r)),
    weekend_days: l.weekendDays ?? [...EXT_WEEKEND],
    ...(extPolicyPayload(l.childPolicy) ? { child_policy: extPolicyPayload(l.childPolicy) } : {}),
    ...(addonsTouched ? { addons: addonsPayload(l.addons) ?? { extras: [] } } : {}),
  };
}

/** Does the change touch what the hotel sees (dates, meal, rooms)? A confirmed booking then waits for the hotel again. */
export function hotelFacing(d: BookingDetail, l: HotelLine | ExternalHotelLine) {
  if (l.checkIn !== d.check_in || l.checkOut !== d.check_out) return true;
  if (l.type === "hotel") {
    if ((l.meal || "") !== (d.meal_plan || "")) return true;
    const was = new Map(d.rooms.map((r) => [r.room_type_id, r.qty]));
    const now = l.rooms.filter((r) => r.qty > 0);
    return now.length !== was.size || now.some((r) => was.get(r.id) !== r.qty);
  }
  const det = (d.service?.details ?? {}) as Record<string, unknown>;
  if ((l.meal || "") !== str(det["meal_plan"])) return true;
  const old = Array.isArray(det["room_lines"])
    ? (det["room_lines"] as Record<string, unknown>[])
    : [];
  return (
    old.length !== l.rooms.length ||
    old.some(
      (x, i) => str(x["room"]) !== l.rooms[i]!.room.trim() || Number(x["qty"]) !== l.rooms[i]!.qty,
    )
  );
}

const labelOf = (t: { name: string; code: string }) =>
  t.code && t.code !== t.name ? `${t.name} (${t.code})` : t.name;

/**
 * Rooms of the customer's sheet that the booking doesn't have, on dates no booked period has (owner
 * 2026-11-19: «baydfhaa lwa7do»): new hotel lines for «ضيف خدمة على الحجز» — same hotel and way of buying,
 * one period per pair of dates, the sheet's names in the rooms. The agent checks the price and books them.
 */
export function linesFromSheet(
  base: BookingDetail,
  rooms: readonly {
    checkIn: string;
    checkOut: string;
    label: string;
    name: string;
    phone: string;
    notes: string;
  }[],
  types: readonly TypeInfo[],
): (HotelLine | ExternalHotelLine)[] {
  const byDates = new Map<string, typeof rooms>();
  for (const r of rooms)
    byDates.set(`${r.checkIn}|${r.checkOut}`, [
      ...(byDates.get(`${r.checkIn}|${r.checkOut}`) ?? []),
      r,
    ]);
  const out: (HotelLine | ExternalHotelLine)[] = [];
  for (const [when, list] of [...byDates].sort(([a], [b]) => a.localeCompare(b))) {
    const [checkIn, checkOut] = when.split("|") as [string, string];
    const line = lineFromDetail(base, types, {});
    const { addons: _a, ...rest } = line;
    if (rest.type === "hotel") {
      const { roomNotes: _n, ...l } = rest;
      const picks: RoomPick[] = (
        types.length
          ? types
          : base.rooms.map((r) => ({
              id: r.room_type_id,
              name: r.name,
              code: r.code,
              occupancy: 2,
            }))
      ).map((t) => ({ id: t.id, name: t.name, code: t.code, occupancy: t.occupancy, qty: 0 }));
      const first = base.rooms.find((r) => r.qty > 0)?.room_type_id ?? picks[0]?.id;
      const roomInfo: Record<string, { name: string; phone: string; notes: string }> = {};
      for (const r of list) {
        const p = picks.find((x) => labelOf(x) === r.label) ?? picks.find((x) => x.id === first);
        if (!p) continue;
        p.qty += 1;
        roomInfo[slotId(p.id, p.qty)] = {
          name: r.name.trim(),
          phone: r.phone.trim(),
          notes: r.notes.trim(),
        };
      }
      out.push({
        ...l,
        key: nextKey(),
        checkIn,
        checkOut,
        rooms: picks,
        roomInfo,
        roomMode: "each",
        assign: {},
        sold: "",
        quoted: { total: null, min: null, ready: false },
      });
    } else {
      const lines: ExternalHotelLine["rooms"] = [];
      for (const r of list) {
        const label = r.label.trim() || rest.rooms[0]?.room || "";
        const have = lines.find((x) => x.room === label);
        if (have) {
          have.qty += 1;
          continue;
        }
        const like = rest.rooms.find((x) => x.room.trim() === label);
        lines.push(
          like
            ? { ...like, key: nextKey(), qty: 1, children: [] }
            : { key: nextKey(), room: label, qty: 1, cost: "", sell: "" },
        );
      }
      for (const x of lines) delete x.children;
      out.push({ ...rest, key: nextKey(), checkIn, checkOut, rooms: lines, pax: null });
    }
  }
  const main = out[0];
  return main ? [main, ...out.slice(1).map((l) => ({ ...l, periodOf: main.key }))] : [];
}

/**
 * A booked hotel that the sell catalog no longer lists (no current offer, off sale): the card still
 * has to open on it, with the booking's own rooms, meal and currency, so it can be edited.
 */
export function hotelFallback(members: readonly BookingDetail[]): CatalogHotel | null {
  const first = members.find((d) => d.kind === "hotel");
  if (!first) return null;
  const hotels = members.filter((d) => d.kind === "hotel");
  const offers = new Map<string, { meal_plan: string; currency: string }>();
  const types = new Map<string, { id: string; code: string; name: string; occupancy: number }>();
  for (const d of hotels) {
    offers.set(`${d.meal_plan ?? ""}|${d.currency}`, {
      meal_plan: d.meal_plan ?? "",
      currency: d.currency,
    });
    for (const r of d.rooms)
      types.set(r.room_type_id, { id: r.room_type_id, code: r.code, name: r.name, occupancy: 2 });
  }
  return {
    id: first.hotel.id,
    name: first.hotel.name,
    address: first.hotel.address,
    cover_path: first.hotel.cover_path,
    phone: first.hotel.phone,
    stars: 0,
    destination: "",
    destination_id: "",
    governorate: "",
    governorate_id: "",
    from_currency: first.currency,
    from_price: 0,
    offers: [...offers.values()],
    room_types: [...types.values()],
  };
}
