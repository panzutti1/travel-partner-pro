// «حجز جديد» — one page: customer, the service receiver («مستلم الخدمة») with the people with him,
// and any mix of services.
// Pure helpers (state → payload, room assignment, checks). The server re-checks everything in
// public.unified_booking_create and books each line through the existing pipeline.
import { nights } from "@/features/operations/model";
import type { Json } from "@/integrations/supabase/types";
import type { FlightSchedule, SupplierService, TransportStop } from "@/features/hotel-bookings/api";
import {
  emptyPick,
  formProgram,
  pickCost,
  pickPersons,
  pickText,
  pickTotal,
  staysText,
  type Program,
  type ProgramForm,
  type ProgramPick,
} from "./program";
import {
  extChildren,
  formPolicy,
  policyProblem,
  type PolicyForm,
} from "@/features/hotels/child-policy";
import {
  emptyTripPick,
  formTrip,
  tripCost,
  tripPersons,
  tripPickText,
  tripTotal,
  type Trip,
  type TripForm,
  type TripPick,
} from "./trip";

export type PaxType = "adult" | "child";
/**
 * One person on the booking. The first one is the service receiver («مستلم الخدمة»); the others are
 * the people with him — their names are optional (a child needs an age).
 */
export type Pax = { key: number; name: string; phone: string; type: PaxType; age: string };

/** Confirmed by the supplier while booking: the line is saved confirmed (the number is optional). */
export type SupplierConfirm = { supplierConfirmed?: boolean; confirmationNo?: string };

export type ServiceKindNB =
  "flight" | "visa" | "hajj" | "umrah" | "transport" | "daytrip" | "other";
export const NB_KINDS = [
  "hotel",
  "transport",
  "flight",
  "visa",
  "hajj",
  "umrah",
  "daytrip",
] as const;
export type NbKind = (typeof NB_KINDS)[number];
export const NB_LABEL: Record<NbKind, string> = {
  hotel: "فندق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرة",
  hajj: "حج",
  umrah: "عمرة",
  daytrip: "رحلة يوم",
};
/** The tiles of «اختار الخدمة»: hajj and umrah share one tile (picked inside the card). */
export const NB_TILES = ["hotel", "transport", "flight", "visa", "pilgrim", "daytrip"] as const;
export type NbTile = (typeof NB_TILES)[number];
export const NB_TILE_LABEL: Record<NbTile, string> = {
  hotel: "فندق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرة",
  pilgrim: "حج وعمرة",
  daytrip: "رحلات اليوم",
};
/** The kind a tile adds, and whether a line counts on that tile. */
export const tileKind = (t: NbTile): NbKind => (t === "pilgrim" ? "umrah" : t);
export const onTile = (t: NbTile, l: Line) =>
  l.type === "service"
    ? t === "pilgrim"
      ? l.kind === "umrah" || l.kind === "hajj"
      : l.kind === t
    : t === "hotel";

/** One room type picked at a contracted hotel. */
export type RoomPick = { id: string; name: string; code: string; occupancy: number; qty: number };

export type HotelLine = {
  key: number;
  type: "hotel";
  hotelId: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  currency: string;
  rooms: RoomPick[];
  /** passenger key → room slot (`<room type id>#<n>`, n from 1); missing = not in a room */
  assign: Record<number, string>;
  /** agreed total for the stay; "" = list price. Worked out from `units` by the card (not typed). */
  sold: string;
  /** what the seller sold each room type for, per room per night (room type id → price; missing = list price) */
  units?: Record<string, string>;
  /** list total and minimum from the quote (rooms + children), for the summary and checks;
   *  `roomMin` = the minimum of ONE room for the whole stay, per room type id */
  quoted: {
    total: number | null;
    min: number | null;
    ready: boolean;
    roomMin?: Record<string, number>;
  };
  /** «إضافات وخصومات» (missing in older drafts) */
  addons?: Addons;
  /** notes per room slot for the hotel (only when editing a booked hotel) */
  roomNotes?: Record<string, string>;
  /** the optional rooming typed while booking, per room slot: guest name / phone / note for the hotel */
  roomInfo?: Record<string, RoomInfo>;
  /** «كل الغرف باسم واحد»: every room under one name (blank = the service receiver) */
  roomMode?: "each" | "one";
  oneRoom?: { name: string; phone: string };
  /** one name: «في غرف فيها أطفال؟» answered yes */
  kidsRooms?: boolean;
  /** the rooms' travellers were placed by hand (the customer's request put children in given rooms) —
   *  the card keeps the assignment instead of re-spreading it (owner 2026-11-30) */
  manualAssign?: boolean;
  /** «فترة تانية لنفس الفندق»: the key of the hotel card this period belongs to (shown inside it) */
  periodOf?: number;
} & SupplierConfirm;

export type RoomInfo = { name: string; phone: string; notes: string };

/** An extra the hotel gives that we don't list: what it costs us and what we sell it for. */
export type HotelExtra = { key: number; name: string; cost: string; sell: string };
/**
 * «إضافات وخصومات» on a hotel line: extras, a discount we give the customer (lowers what the
 * customer owes) and a discount the hotel gives us (lowers what we owe it; the customer doesn't see it).
 */
export type Addons = {
  extras: HotelExtra[];
  customerDiscount: string;
  supplierDiscount: string;
  /** why each discount was given (optional) */
  customerDiscountReason?: string;
  supplierDiscountReason?: string;
};
export const emptyAddons = (): Addons => ({
  extras: [],
  customerDiscount: "",
  supplierDiscount: "",
});

/** One room type in an outside hotel: how many, and the price of one room for one night. */
export type ExtRoom = {
  key: number;
  room: string;
  qty: number;
  /** a weekday night */
  cost: string;
  sell: string;
  /** a weekend night ("" / missing = same as a weekday night) */
  costWeekend?: string;
  sellWeekend?: string;
  /** children's ages, one list per room of this type (room 1, room 2…) */
  children?: number[][];
};

/** Weekend nights by default: Thursday and Friday nights (ISO 1=Mon … 7=Sun). */
export const EXT_WEEKEND: readonly number[] = [4, 5];

/**
 * A hotel we are not contracted with («خارجي»). «مباشر» = bought from the hotel itself (a registered
 * hotel → its own supplier account); «وسيط» = bought through a company. The accounts follow that choice.
 */
export type ExternalHotelLine = {
  key: number;
  type: "external_hotel";
  channel: "direct" | "intermediary";
  /** registered hotel (direct); empty with a typed name = a new hotel, registered as a supplier when booking */
  hotelId: string;
  hotelName: string;
  city: string;
  address: string;
  /** a new hotel (direct, not registered yet): who we talk to there (owner 2026-11-27) */
  contactName?: string;
  contactPhone?: string;
  checkIn: string;
  checkOut: string;
  meal: string;
  rooms: ExtRoom[];
  /** the intermediary company */
  supplierId: string;
  currency: string;
  pax: number[] | null;
  /** «إضافات وخصومات» (missing in older drafts) */
  addons?: Addons;
  /** which week days are weekend nights (ISO 1..7; missing = EXT_WEEKEND) */
  weekendDays?: number[];
  /** the company's child policy, typed by the agent (needed when a room has children) */
  childPolicy?: PolicyForm;
  /** «فترة تانية لنفس الفندق»: the key of the hotel card this period belongs to (shown inside it) */
  periodOf?: number;
  /** «شيت التسكين»: the receiver, phone and note of each room, by slot `${room key}#${n}` (children stay on the room line) */
  roomInfo?: Record<string, RoomInfo>;
} & SupplierConfirm;

/** a transport company typed by name in «إنشاء حجز» (not registered yet) */
export type NewCompany = { name: string; phone: string; contact: string };

/** What is wrong with a new transport company, or null (owner 2026-12-02: the phone is required, like a hotel). */
export function newCompanyProblem(c: NewCompany | undefined): string | null {
  if (!c || c.name.trim().length < 2) return "اختار شركة النقل أو اكتب اسمها";
  if (c.phone.replace(/\D/g, "").length < 7) return "اكتب تليفون شركة النقل الجديدة";
  return null;
}

export type ServiceLine = {
  key: number;
  type: "service";
  kind: ServiceKindNB;
  /** an offer from the catalog, or an outside service priced by phone */
  source: "offer" | "manual";
  offerId: string;
  supplierId: string;
  title: string;
  date: string;
  currency: string;
  cost: string;
  sell: string;
  details: Record<string, string>;
  /** passenger keys on this service; null = everybody */
  pax: number[] | null;
  /** outside transport: one name per seat (free text; seats needn't be the booking's passengers) */
  seatNames?: string[] | undefined;
  /** outside transport: a company typed by name that isn't registered — registered as a supplier when the
   * booking is saved (`registerNewTransport`, owner 2026-12-02) */
  newCompany?: NewCompany | undefined;
  /** offer unit price (per person or per booking) for totals */
  offer: {
    sell: number;
    min: number | null;
    pricing: "person" | "booking";
    currency: string;
    /** umrah/hajj program: priced by hotel option and people per room */
    program?: Program | null;
    /** the offer's supplier (its payment terms apply) */
    supplier?: string;
    /** day trip: priced by option and adults / children / infants */
    trip?: Trip | null;
  } | null;
  /** program bookings: the hotel option and people per room type */
  programPick?: ProgramPick | undefined;
  /** another company's umrah/hajj program, typed like ours (priced from it on the page) */
  extProgram?: ProgramForm | undefined;
  /** day trips: the option, people and pickup point */
  tripPick?: TripPick | undefined;
  /** another company's day trip, typed like ours (priced from it on the page) */
  extTrip?: TripForm | undefined;
  /** «إضافات وخصومات»: extras and both discounts on top of the price, like a hotel (owner 2026-12-11) */
  addons?: Addons | undefined;
} & SupplierConfirm;

export type Line = HotelLine | ExternalHotelLine | ServiceLine;

export type CustomerState =
  | { mode: "existing"; id: string; name: string; phone: string }
  | { mode: "new"; name: string; phone: string; kind: "individual" };

export const digits = (s: string) => s.replace(/\D/g, "");
export const phoneOk = (s: string) => digits(s).length >= 7;

let seq = 1;
export const nextKey = () => seq++;
/** After restoring a draft: new passenger / line keys start above the restored ones. */
export const keysAbove = (n: number) => {
  if (n >= seq) seq = n + 1;
};

export const newPax = (p: Partial<Pax> = {}): Pax => ({
  key: nextKey(),
  name: "",
  phone: "",
  type: "adult",
  age: "",
  ...p,
});

/**
 * «مستلم الخدمة» and the people with him: keep the receiver (first) and set how many adults and
 * children are with him. Typed people stay; extra rows are dropped from the end, unnamed first.
 */
export function partySize(pax: readonly Pax[], adultsWith: number, children: number): Pax[] {
  const [first, ...rest] = pax.length ? pax : [newPax()];
  const fit = (list: Pax[], n: number, type: PaxType) => {
    const out = [...list];
    while (out.length > n) {
      const i = out.map((p) => !p.name.trim()).lastIndexOf(true);
      out.splice(i >= 0 ? i : out.length - 1, 1);
    }
    while (out.length < n) out.push(newPax({ type }));
    return out;
  };
  const a = fit(
    rest.filter((p) => p.type === "adult"),
    Math.max(0, adultsWith),
    "adult",
  );
  const c = fit(
    rest.filter((p) => p.type === "child"),
    Math.max(0, children),
    "child",
  );
  return [{ ...first!, type: "adult" }, ...a, ...c];
}

export const slotId = (typeId: string, n: number) => `${typeId}#${n}`;

/**
 * A room changes type in the sheet: it leaves its type (the later rooms of that type move up one) and joins the new
 * type as its last room, taking its names, notes and guests with it. null = nothing to do (same / unknown type).
 */
export function retypeRoomIn(
  rooms: readonly RoomPick[],
  roomInfo: Record<string, RoomInfo>,
  assign: Record<number, string>,
  slot: string,
  toType: string,
  notes?: Record<string, string>,
): {
  rooms: RoomPick[];
  roomInfo: Record<string, RoomInfo>;
  assign: Record<number, string>;
  roomNotes?: Record<string, string>;
} | null {
  const [fromType = "", at = "0"] = slot.split("#");
  const target = rooms.find((r) => r.id === toType);
  if (!target || toType === fromType) return null;
  const n = Number(at);
  const dest = slotId(toType, target.qty + 1);
  const move = (sl: string) => {
    if (sl === slot) return dest;
    const [t = "", m = "0"] = sl.split("#");
    return t === fromType && Number(m) > n ? slotId(t, Number(m) - 1) : sl;
  };
  const info: Record<string, RoomInfo> = {};
  for (const [k, v] of Object.entries(roomInfo)) info[move(k)] = v;
  const asg: Record<number, string> = {};
  for (const [k, v] of Object.entries(assign)) asg[Number(k)] = move(v);
  const nts: Record<string, string> = {};
  for (const [k, v] of Object.entries(notes ?? {})) nts[move(k)] = v;
  return {
    ...(notes ? { roomNotes: nts } : {}),
    rooms: rooms.map((r) =>
      r.id === fromType
        ? { ...r, qty: Math.max(0, r.qty - 1) }
        : r.id === toType
          ? { ...r, qty: r.qty + 1 }
          : r,
    ),
    roomInfo: info,
    assign: asg,
  };
}

/** Every room of the line, in order: [{slot, typeId, n, name, occupancy}]. */
export function roomSlots(rooms: readonly RoomPick[]) {
  const out: { slot: string; typeId: string; n: number; name: string; occupancy: number }[] = [];
  for (const r of rooms)
    for (let n = 1; n <= r.qty; n++)
      out.push({ slot: slotId(r.id, n), typeId: r.id, n, name: r.name, occupancy: r.occupancy });
  return out;
}

/**
 * Put passengers into rooms in the order they were typed: adults fill a room up to its occupancy,
 * a child goes with the adults before it (a family stays together).
 */
export function autoAssign(
  pax: readonly Pax[],
  rooms: readonly RoomPick[],
): Record<number, string> {
  const slots = roomSlots(rooms);
  const out: Record<number, string> = {};
  if (slots.length === 0) return out;
  let i = 0;
  let adults = 0;
  for (const p of pax) {
    if (p.type === "adult") {
      if (adults >= (slots[i]?.occupancy ?? 2) && i < slots.length - 1) {
        i += 1;
        adults = 0;
      }
      adults += 1;
    }
    out[p.key] = slots[i]!.slot;
  }
  return out;
}

/**
 * «شيت التسكين» before the booking exists: the same rooms as a booking file, so the customer's Excel
 * sheet can be sent now and uploaded on the booking page later (rows are keyed by room type + number).
 */
export function roomingDraft(
  l: HotelLine,
  pax: readonly Pax[],
  hotelName: string,
  customerName: string,
) {
  const n = extNights(l.checkIn, l.checkOut);
  const one = l.roomMode === "one";
  const rooms = l.rooms
    .filter((r) => r.qty > 0)
    .map((r) => {
      const rows = Array.from({ length: r.qty }, (_, i) => {
        const slot = slotId(r.id, i + 1);
        const inRoom = pax.filter((p) => l.assign[p.key] === slot);
        const x = l.roomInfo?.[slot];
        const autoName = inRoom
          .filter((p) => p.type === "adult" && p.name.trim())
          .map((p) => p.name.trim())
          .join(" + ");
        const autoPhone =
          inRoom.find((p) => p.type === "adult" && p.phone.trim())?.phone.trim() ?? "";
        return {
          name: one
            ? l.oneRoom?.name.trim() || pax[0]?.name.trim() || ""
            : x?.name.trim() || autoName,
          phone: one
            ? l.oneRoom?.phone.trim() || pax[0]?.phone.trim() || ""
            : x?.phone.trim() || autoPhone,
          notes: x?.notes.trim() ?? "",
          kids: inRoom
            .filter((p) => p.type === "child" && p.age.trim() !== "")
            .map((p) => Number(p.age)),
        };
      });
      return {
        room_type_id: r.id,
        code: r.code,
        name: r.name,
        qty: r.qty,
        unit_total: 0,
        per_night: 0,
        total: 0,
        guest_names: rows.map((x) => x.name),
        guest_phones: rows.map((x) => x.phone),
        guest_notes: rows.map((x) => x.notes),
        child_ages: rows.map((x) => x.kids),
      };
    });
  return {
    reservation_id: "",
    ref: "حجز جديد",
    customer: { name: customerName },
    hotel: { name: hotelName },
    check_in: l.checkIn,
    check_out: l.checkOut,
    nights: n,
    meal_plan: l.meal,
    hotel_confirmation_no: "",
    rooms,
  };
}

/**
 * One rooming sheet for every hotel of the booking, made before booking (owner 2026-11-19: «sheet wa7d le
 * koll»): one period per hotel line, keyed «L<line key>», with its dates. Contracted rooms keep their
 * type ids; an outside hotel's rooms are «x<index>» (no ids yet — the booking page maps them).
 */
export function draftGroupViews(
  lines: readonly Line[],
  pax: readonly Pax[],
  hotelName: (id: string) => string,
  customerName: string,
) {
  const out = [];
  for (const l of lines) {
    if (l.type === "hotel") {
      if (!l.hotelId || !l.rooms.some((r) => r.qty > 0)) continue;
      out.push({
        ...roomingDraft(l, pax, hotelName(l.hotelId), customerName),
        reservation_id: `L${l.key}`,
        ref: "",
        kind: "hotel",
        stage: "awaiting",
      });
    } else if (l.type === "external_hotel") {
      const name = l.hotelName.trim() || (l.hotelId ? hotelName(l.hotelId) : "");
      // a room whose type isn't written yet is still a room on the sheet (owner 2026-11-28: like a contracted hotel)
      const rooms = l.rooms.filter((r) => r.qty > 0);
      if (!name || !rooms.length) continue;
      out.push({
        reservation_id: `L${l.key}`,
        ref: "",
        kind: "hotel",
        stage: "awaiting",
        customer: { name: customerName },
        hotel: { name },
        check_in: l.checkIn,
        check_out: l.checkOut,
        nights: extNights(l.checkIn, l.checkOut),
        meal_plan: l.meal,
        hotel_confirmation_no: "",
        rooms: l.rooms.map((r, i) => ({
          room_type_id: `x${i}`,
          code: "",
          name: r.room.trim(),
          qty: r.qty,
          unit_total: 0,
          per_night: 0,
          total: 0,
          guest_names: [],
          child_ages: r.children ?? [],
        })),
      });
    }
  }
  return out.sort((a, b) => a.check_in.localeCompare(b.check_in));
}

/**
 * The whole-booking sheet read back in «إنشاء حجز»: names / phones / notes go into each contracted hotel's
 * rooming (`roomInfo`), contracted and outside alike (owner 2026-11-25).
 */
type HotelPeriod = HotelLine | ExternalHotelLine;
type SheetRow = {
  key: string;
  name: string;
  phone: string;
  notes: string;
  checkIn?: string;
  checkOut?: string;
  /** another room type of the hotel for this room (label) */
  retype?: string;
};

/** A room type of the hotel by its label (to change a room's type from the sheet). */
export type TypeOf = (
  label: string,
) => { id: string; name: string; code: string; occupancy: number } | undefined;

/** The periods of one hotel card: the card itself first, then its periods in date order. */
export function periodGroup(lines: readonly Line[], main: number): HotelPeriod[] {
  const m = lines.find((l) => l.key === main);
  if (!m || m.type === "service") return [];
  return [
    m,
    ...lines
      .filter((l): l is HotelPeriod => l.type !== "service" && l.periodOf === main)
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
  ];
}

const confirmOf = (l: SupplierConfirm): SupplierConfirm => ({
  ...(l.supplierConfirmed !== undefined ? { supplierConfirmed: l.supplierConfirmed } : {}),
  ...(l.confirmationNo !== undefined ? { confirmationNo: l.confirmationNo } : {}),
});

/** The line without its extras / discounts (a period: they are the card's). */
function noAddons<T extends HotelPeriod>(l: T): T {
  const { addons: _a, ...rest } = l;
  return rest as T;
}

/** What a period shares with its card (hotel, how it is bought, meal, currency, confirmation). */
export function sharedPeriod(main: HotelPeriod, p: HotelPeriod): HotelPeriod {
  const c = confirmOf(main);
  if (main.type === "hotel" && p.type === "hotel")
    return { ...p, ...c, hotelId: main.hotelId, meal: main.meal, currency: main.currency };
  if (main.type === "external_hotel" && p.type === "external_hotel")
    return {
      ...p,
      ...c,
      channel: main.channel,
      hotelId: main.hotelId,
      hotelName: main.hotelName,
      city: main.city,
      address: main.address,
      contactName: main.contactName ?? "",
      contactPhone: main.contactPhone ?? "",
      supplierId: main.supplierId,
      meal: main.meal,
      currency: main.currency,
      ...(main.weekendDays ? { weekendDays: main.weekendDays } : {}),
      ...(main.childPolicy ? { childPolicy: main.childPolicy } : {}),
    };
  return p;
}

const validStay = (a: string, b: string) => {
  const n = extNights(a, b);
  return n >= 1 && n <= 60;
};

/**
 * The whole-booking sheet read back in «إنشاء حجز» (owner 2026-11-19: «23adel date aw ay 7aga w system
 * yafhmhaa w ya3del al 7agz»): names / phones / notes go into each contracted room, and a room whose dates
 * were changed moves to the period with those dates — a new period when there is none, and a period left
 * with no rooms goes away. Children stay with their room; an agreed price of a changed period is cleared.
 */
export function applyDraftSheet(
  group: readonly HotelPeriod[],
  byLine: ReadonlyMap<string, readonly SheetRow[]>,
  typeOf: TypeOf = () => undefined,
  /** rows beyond the card's rooms (the customer's sheet): rooms to add — `period` = «L<key>» or "" */
  extra: readonly {
    period: string;
    label: string;
    checkIn: string;
    checkOut: string;
    name: string;
    phone: string;
    notes: string;
  }[] = [],
): {
  lines: HotelPeriod[];
  filled: number;
  outside: number;
  moved: number;
  retyped: number;
  added: number;
  issues: string[];
} {
  let retyped = 0;
  let added = 0;
  const issues: string[] = [];
  let filled = 0;
  const outside = 0;
  let moved = 0;
  type Unit = {
    src: HotelPeriod;
    typeId: string;
    ext: number;
    info: RoomInfo | undefined;
    kids: number[] | undefined;
    in: string;
    out: string;
    /** the room's new type: contracted = the hotel's room type, outside = its name */
    pick?: RoomPick | undefined;
    label?: string | undefined;
  };
  const units: Unit[] = [];
  for (const l of group) {
    const rows = new Map(
      (byLine.get(`L${l.key}`) ?? []).map((r) => [r.key.trim().toLowerCase(), r]),
    );
    const take = (key: string, base: Omit<Unit, "in" | "out">) => {
      const r = rows.get(key.toLowerCase());
      let ci = l.checkIn;
      let co = l.checkOut;
      if (r && (r.checkIn || r.checkOut)) {
        const a = r.checkIn || l.checkIn;
        const b = r.checkOut || l.checkOut;
        if (validStay(a, b)) [ci, co] = [a, b];
        else issues.push(`تواريخ غلط في صف «${r.name || key}» — فضلت ${l.checkIn} ← ${l.checkOut}`);
      }
      if (ci !== l.checkIn || co !== l.checkOut) moved++;
      let info = base.info;
      // outside hotels too (owner 2026-11-25: «نفس الحاجات اللي في الداخلي تبقى في الخارجي»)
      if (r && (r.name.trim() || r.phone.trim() || r.notes.trim())) {
        const cur = info ?? { name: "", phone: "", notes: "" };
        info = {
          name: r.name.trim() || cur.name,
          phone: r.phone.trim() || cur.phone,
          notes: r.notes.trim() || cur.notes,
        };
        if (r.name.trim()) filled++;
      }
      let pick: RoomPick | undefined;
      let label: string | undefined;
      if (r?.retype) {
        if (l.type === "hotel") {
          const t = typeOf(r.retype);
          if (t && t.id !== base.typeId) {
            pick = { ...t, qty: 0 };
            retyped++;
          } else if (!t) issues.push(`نوع «${r.retype}» مش في الفندق — الغرفة فضلت زي ما هي`);
        } else if (r.retype !== l.rooms[base.ext]?.room) {
          label = r.retype;
          retyped++;
        }
      }
      units.push({
        ...base,
        ...(pick ? { typeId: pick.id, pick } : {}),
        ...(label ? { label } : {}),
        info,
        in: ci,
        out: co,
      });
    };
    if (l.type === "hotel")
      for (const x of roomSlots(l.rooms))
        take(x.slot, {
          src: l,
          typeId: x.typeId,
          ext: -1,
          info: l.roomInfo?.[x.slot],
          kids: undefined,
        });
    else
      l.rooms.forEach((r, i) => {
        if (!r.room.trim()) return;
        for (let n = 1; n <= r.qty; n++)
          take(`x${i}#${n}`, {
            src: l,
            typeId: "",
            ext: i,
            info: l.roomInfo?.[`${r.key}#${n}`],
            kids: r.children?.[n - 1],
          });
      });
  }
  // rooms the sheet has beyond the card's (owner 2026-11-19: «lw system shaf … mash dayfa … baydfhaa»)
  for (const x of extra) {
    const src = group.find((l) => `L${l.key}` === x.period) ?? group[0];
    if (!src) break;
    const ok = validStay(x.checkIn, x.checkOut);
    const ci = ok ? x.checkIn : src.checkIn;
    const co = ok ? x.checkOut : src.checkOut;
    const info = { name: x.name.trim(), phone: x.phone.trim(), notes: x.notes.trim() };
    if (src.type === "hotel") {
      const t = (x.label && typeOf(x.label)) || src.rooms.find((r) => r.qty > 0) || src.rooms[0];
      if (!t) continue;
      const pick: RoomPick = {
        id: t.id,
        name: t.name,
        code: t.code,
        occupancy: t.occupancy,
        qty: 0,
      };
      units.push({ src, typeId: t.id, ext: -1, info, kids: undefined, in: ci, out: co, pick });
      if (info.name) filled++;
    } else {
      const i = src.rooms.findIndex((r) => r.room.trim() === x.label.trim());
      const label = i < 0 && x.label.trim() ? x.label.trim() : undefined;
      units.push({
        src,
        typeId: "",
        ext: i < 0 ? 0 : i,
        info,
        kids: undefined,
        in: ci,
        out: co,
        ...(label ? { label } : {}),
      });
      if (info.name) filled++;
    }
    added++;
  }
  if (!units.length) return { lines: [...group], filled, outside, moved, retyped, added, issues };

  // one period per pair of dates, earliest first
  const buckets = new Map<string, Unit[]>();
  for (const u of [...units].sort((a, b) => a.in.localeCompare(b.in) || a.out.localeCompare(b.out)))
    buckets.set(`${u.in}|${u.out}`, [...(buckets.get(`${u.in}|${u.out}`) ?? []), u]);
  const main = group[0]!;
  const used = new Set<number>();
  const out: HotelPeriod[] = [];
  for (const [when, list] of buckets) {
    const [ci, co] = when.split("|") as [string, string];
    const same =
      group.find((l) => !used.has(l.key) && l.checkIn === ci && l.checkOut === co) ??
      group.find(
        (l) =>
          !used.has(l.key) &&
          l.key === list[0]!.src.key &&
          !buckets.has(`${l.checkIn}|${l.checkOut}`),
      );
    const src = list[0]!.src;
    const base: HotelPeriod =
      same ??
      (src.type === "hotel"
        ? { ...noAddons(src), key: nextKey(), roomInfo: {} }
        : { ...noAddons(src), key: nextKey() });
    used.add(base.key);
    let next: HotelPeriod;
    if (base.type === "hotel") {
      const types = new Map(base.rooms.map((r) => [r.id, { ...r, qty: 0 }]));
      const info: Record<string, RoomInfo> = {};
      for (const u of list) {
        const src =
          u.pick ??
          (u.src.type === "hotel" ? u.src.rooms.find((r) => r.id === u.typeId) : undefined);
        const t = types.get(u.typeId) ?? (src ? { ...src, qty: 0 } : undefined);
        if (!t) continue;
        t.qty += 1;
        types.set(u.typeId, t);
        if (u.info) info[slotId(u.typeId, t.qty)] = u.info;
      }
      const rooms = [...types.values()];
      const changed =
        base.checkIn !== ci ||
        base.checkOut !== co ||
        rooms.map((r) => `${r.id}:${r.qty}`).join() !==
          base.rooms.map((r) => `${r.id}:${r.qty}`).join();
      next = {
        ...base,
        checkIn: ci,
        checkOut: co,
        rooms,
        roomInfo: info,
        assign: keepAssign(base.assign, rooms),
        ...(changed ? { sold: "", quoted: { total: null, min: null, ready: false } } : {}),
      };
    } else {
      const rooms: ExtRoom[] = [];
      const seen = new Map<string, ExtRoom>();
      const info: Record<string, RoomInfo> = {};
      const put = (r: ExtRoom, u: Unit) => {
        if (u.info && (u.info.name || u.info.phone || u.info.notes))
          info[`${r.key}#${r.qty}`] = u.info;
      };
      for (const u of list) {
        if (u.src.type !== "external_hotel") continue;
        const r = u.src.rooms[u.ext];
        if (!r) continue;
        const id = `${u.src.key}:${u.ext}:${u.label ?? ""}`;
        const cur = seen.get(id);
        if (cur) {
          cur.qty += 1;
          cur.children = [...(cur.children ?? []), u.kids ?? []];
          put(cur, u);
        } else {
          // another room type: its own line, prices to be typed by the agent
          const copy: ExtRoom = u.label
            ? {
                key: nextKey(),
                room: u.label,
                qty: 1,
                cost: "",
                sell: "",
                children: [u.kids ?? []],
              }
            : {
                ...r,
                key: u.src.key === base.key ? r.key : nextKey(),
                qty: 1,
                children: [u.kids ?? []],
              };
          seen.set(id, copy);
          rooms.push(copy);
          put(copy, u);
        }
      }
      for (const r of rooms) if (!(r.children ?? []).some((c) => c.length)) delete r.children;
      next = { ...base, checkIn: ci, checkOut: co, rooms, roomInfo: info };
    }
    out.push(next);
  }
  // the card stays the card (its extras, discounts, confirmation); the rest are its periods
  const cardIdx = Math.max(
    0,
    out.findIndex((l) => l.key === main.key),
  );
  const card = out[cardIdx]!;
  const fixedCard: HotelPeriod = {
    ...noAddons(card),
    key: main.key,
    ...(main.addons ? { addons: main.addons } : {}),
    ...confirmOf(main),
  };
  delete fixedCard.periodOf;
  const rest = out
    .filter((_, i) => i !== cardIdx)
    .map((l) => sharedPeriod(fixedCard, { ...noAddons(l), periodOf: main.key }));
  return { lines: [fixedCard, ...rest], filled, outside, moved, retyped, added, issues };
}

/** Lines that are the same hotel bought the same way (one confirmation covers them all). */
export function sameHotelLine(a: Line, b: Line): boolean {
  if (a.key === b.key) return false;
  if (a.type === "hotel" && b.type === "hotel") return !!a.hotelId && a.hotelId === b.hotelId;
  if (a.type === "external_hotel" && b.type === "external_hotel") {
    if (a.channel !== b.channel) return false;
    if (a.channel === "direct")
      return a.hotelId || b.hotelId
        ? !!a.hotelId && a.hotelId === b.hotelId
        : !!a.hotelName.trim() &&
            a.hotelName.trim().toLowerCase() === b.hotelName.trim().toLowerCase();
    return (
      !!a.supplierId &&
      a.supplierId === b.supplierId &&
      a.hotelName.trim().toLowerCase() === b.hotelName.trim().toLowerCase()
    );
  }
  return false;
}

/** Drop assignments to rooms that no longer exist. */
export function keepAssign(assign: Record<number, string>, rooms: readonly RoomPick[]) {
  const ok = new Set(roomSlots(rooms).map((s) => s.slot));
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(assign)) if (ok.has(v)) out[Number(k)] = v;
  return out;
}

/** Children's ages per room of one room type (input for the children price quote). */
export function childAges(line: HotelLine, pax: readonly Pax[], typeId: string, qty: number) {
  const rooms: number[][] = Array.from({ length: qty }, () => []);
  for (const p of pax) {
    const s = line.assign[p.key];
    if (p.type !== "child" || !s) continue;
    const [t, n] = s.split("#");
    if (t !== typeId) continue;
    const age = Number(p.age);
    if (p.age.trim() !== "" && Number.isFinite(age)) rooms[Number(n) - 1]?.push(age);
  }
  return rooms;
}

const num = (s: string) => {
  const v = s.trim().replace(/,/g, "");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** The per-night price typed for a room type, or null (empty / not a number). */
/** at least one room type was priced per night */
export const hasUnits = (l: HotelLine) =>
  l.rooms.some((r) => r.qty > 0 && num(l.units?.[r.id] ?? "") !== null);
/** `sell_unit` for the server, only when typed */
export const unitField = (l: HotelLine, id: string) => {
  const u = num(l.units?.[id] ?? "");
  return u === null ? {} : { sell_unit: u };
};

export const unitOf = (l: HotelLine, id: string): number | null => num(l.units?.[id] ?? "");

/** A contracted hotel whose discount / agreed price is under the minimum: booked at the full price, the price
 *  asked of the GM right after (owner 2026-11-28: «يتسجل بالسعر الكامل لحد ما المدير يوافق»). */
export type DeferredPrice = {
  index: number;
  addons: ReturnType<typeof addonsPayload> | null;
  sold: number | null;
  units: Record<string, number> | null;
};
export function deferBelowHotels(
  lines: readonly Line[],
  pax: readonly Pax[],
  margins: MarginAmounts = {},
): { send: Line[]; deferred: DeferredPrice[] } {
  const deferred: DeferredPrice[] = [];
  const send = lines.map((l, index) => {
    if (l.type !== "hotel" || linePriceIssues(l, pax, margins).length === 0) return l;
    const units = hasUnits(l)
      ? Object.fromEntries(
          l.rooms
            .filter((r) => r.qty > 0 && unitOf(l, r.id) !== null)
            .map((r) => [r.id, unitOf(l, r.id)!]),
        )
      : null;
    deferred.push({
      index,
      addons: l.addons ? addonsPayload(l.addons) : null,
      sold: units ? null : num(l.sold),
      units,
    });
    return {
      ...l,
      sold: "",
      units: {},
      ...(l.addons
        ? { addons: { ...l.addons, customerDiscount: "", customerDiscountReason: "" } }
        : {}),
    } as Line;
  });
  return { send, deferred };
}

/** One room for the whole stay at the per-night price (cents rounded like the server). */
export const roomStay = (unit: number, n: number) => Math.round(unit * n * 100) / 100;

/**
 * Total of the stay when the seller priced rooms per night: typed rooms at their price, the others at
 * list, children at list. null = nothing typed (the list / agreed total stays) or a price is unknown.
 */
export function soldFromUnits(
  units: Record<string, string> | undefined,
  rooms: readonly { id: string; qty: number; total: number | null }[],
  n: number,
  kids: number,
): number | null {
  let any = false;
  let sum = kids;
  for (const r of rooms) {
    if (r.qty <= 0) continue;
    const u = num(units?.[r.id] ?? "");
    if (u !== null) {
      any = true;
      sum += r.qty * roomStay(u, n);
    } else if (r.total === null) return null;
    else sum += r.qty * r.total;
  }
  return any ? Math.round(sum * 100) / 100 : null;
}

/** Room types priced under their minimum (per room, whole stay). */
export function unitsUnderMin(l: HotelLine): string[] {
  const n = nights(l.checkIn, l.checkOut);
  return l.rooms
    .filter((r) => {
      if (r.qty <= 0) return false;
      const u = unitOf(l, r.id);
      const m = l.quoted.roomMin?.[r.id];
      return u !== null && m !== undefined && roomStay(u, n) < m - 0.005;
    })
    .map((r) => r.name);
}

/** Nights between two ISO dates (0 when the dates are missing or backwards). */
export function extNights(checkIn: string, checkOut: string) {
  if (!checkIn || !checkOut) return 0;
  const d = (Date.parse(checkOut + "T00:00:00Z") - Date.parse(checkIn + "T00:00:00Z")) / 86_400_000;
  return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
}

/** Weekend nights between two dates (the night of a day counts by that day). */
export function extWeekendNights(checkIn: string, checkOut: string, days: readonly number[]) {
  const n = extNights(checkIn, checkOut);
  let wk = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.parse(checkIn + "T00:00:00Z") + i * 86_400_000).getUTCDay();
    if (days.includes(d === 0 ? 7 : d)) wk++;
  }
  return wk;
}

/**
 * Outside hotel totals: each room type × count × (weekday nights × weekday price + weekend nights ×
 * weekend price), cost and sell. Same sums as ops_private.ext_hotel_rooms_dates, which the server uses
 * (the page only shows them).
 */
export function extTotals(
  l: Pick<ExternalHotelLine, "rooms" | "checkIn" | "checkOut"> & {
    weekendDays?: number[] | undefined;
    childPolicy?: PolicyForm | undefined;
  },
) {
  const n = extNights(l.checkIn, l.checkOut);
  const wk = extWeekendNights(l.checkIn, l.checkOut, l.weekendDays ?? EXT_WEEKEND);
  let cost = 0;
  let sell = 0;
  let complete = l.rooms.length > 0;
  const lines = l.rooms.map((r) => {
    const c = num(r.cost);
    const v = num(r.sell);
    const cw = num(r.costWeekend ?? "") ?? c;
    const vw = num(r.sellWeekend ?? "") ?? v;
    if (!r.room.trim() || !(r.qty > 0) || c === null || v === null || v <= 0) complete = false;
    const lc = Math.round(((c ?? 0) * (n - wk) + (cw ?? 0) * wk) * r.qty * 100) / 100;
    const ls = Math.round(((v ?? 0) * (n - wk) + (vw ?? 0) * wk) * r.qty * 100) / 100;
    cost += lc;
    sell += ls;
    return { key: r.key, cost: lc, sell: ls };
  });
  // children by the typed policy (same sums as ops_private.ext_hotel_children)
  const kids = extChildren(
    l.childPolicy ? formPolicy(l.childPolicy) : null,
    l.rooms.map((r) => ({
      room: r.room.trim(),
      cost: num(r.cost),
      sell: num(r.sell),
      costWeekend: num(r.costWeekend ?? ""),
      sellWeekend: num(r.sellWeekend ?? ""),
      children: (r.children ?? []).slice(0, r.qty),
    })),
    n,
    wk,
  );
  cost += kids.cost;
  sell += kids.sell;
  return {
    nights: n,
    weekendNights: wk,
    cost: Math.round(cost * 100) / 100,
    sell: Math.round(sell * 100) / 100,
    profit: Math.round((sell - cost) * 100) / 100,
    lines,
    kids,
    complete: complete && n > 0 && !kids.problem,
  };
}

/** Children's ages per room unit as the server takes them (trailing empty rooms dropped). */
export function extChildrenPayload(r: Pick<ExtRoom, "children" | "qty">) {
  const units = (r.children ?? []).slice(0, r.qty).map((u) => u.filter((a) => Number.isFinite(a)));
  while (units.length > 0 && units[units.length - 1]!.length === 0) units.pop();
  return units;
}

/** The typed child policy for the server (null = none). */
export function extPolicyPayload(f: PolicyForm | undefined) {
  if (!f) return null;
  const p = formPolicy(f);
  return p ? { max_age: p.max_age, order: p.order, rules: p.rules } : null;
}

/** One outside room as the server takes it (weekend prices only when typed). */
export function extRoomLine(r: ExtRoom) {
  const cw = num(r.costWeekend ?? "");
  const sw = num(r.sellWeekend ?? "");
  return {
    room: r.room.trim(),
    qty: r.qty,
    cost_night: num(r.cost),
    sell_night: num(r.sell),
    ...(cw !== null ? { cost_weekend: cw } : {}),
    ...(sw !== null ? { sell_weekend: sw } : {}),
    ...(extChildrenPayload(r).length ? { children: extChildrenPayload(r) } : {}),
  };
}

/** «2 دبل + 1 تربل» */
export const extRoomsText = (rooms: readonly ExtRoom[]) =>
  rooms
    .filter((r) => r.room.trim() && r.qty > 0)
    .map((r) => `${r.qty} ${r.room.trim()}`)
    .join(" + ");

/** Outside transport: totals from the seat prices (agreed seat price, or the company's price). */
export function transportTotals(l: ServiceLine) {
  const d = l.details;
  const seats = l.seatNames?.length ?? l.pax?.length ?? Number(d["seats"] ?? 0);
  const unitCost = num(d["seat_cost"] ?? "") ?? num(d["seat_price"] ?? "");
  const unitSell = num(d["seat_sell"] ?? "");
  const costN = unitCost !== null && seats > 0 ? Math.round(unitCost * seats * 100) / 100 : null;
  const sellN = unitSell !== null && seats > 0 ? Math.round(unitSell * seats * 100) / 100 : null;
  const round = d["trip"] === "round";
  const route = [d["from"], d["to"]].filter((x) => x && x.trim()).join(" ← ");
  const flight = l.kind === "flight";
  const title =
    l.kind === "daytrip"
      ? [(d["trip"] ?? "").trim() || "رحلة", (d["option"] ?? "").trim(), (d["pax"] ?? "").trim()]
          .filter(Boolean)
          .join(" · ")
      : l.kind === "umrah" || l.kind === "hajj"
        ? [
            `${l.kind === "umrah" ? "عمرة" : "حج"} ${(d["program"] ?? "").trim()}`.trim(),
            (d["room"] ?? "").trim(),
            seats > 0 ? `${seats} ${seats === 1 ? "فرد" : "أفراد"}` : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : l.kind === "visa"
          ? [
              `تأشيرة ${(d["country"] ?? "").trim()}`.trim(),
              (d["visa_type"] ?? "").trim(),
              (d["entries"] ?? "").trim(),
              seats > 0 ? `${seats} ${seats === 1 ? "تأشيرة" : "تأشيرات"}` : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : [
              `${flight ? "طيران" : "نقل"} ${route}`.trim(),
              round ? "ذهاب وعودة" : "ذهاب",
              seats > 0
                ? flight
                  ? `${seats} ${seats === 1 ? "تذكرة" : "تذاكر"}`
                  : `${seats} كرسي`
                : "",
              flight ? (d["airline"] ?? "").trim() : "",
            ]
              .filter(Boolean)
              .join(" · ");
  return {
    cost: costN === null ? "" : String(costN),
    sell: sellN === null ? "" : String(sellN),
    costN,
    sellN,
    title,
    ready: costN !== null && sellN !== null,
  };
}

/** Recomputes an outside program line from what was typed: totals, title and the details kept on
    the booking (option, hotels, rooms, route…). */
/** Another company's day trip, the simple way (owner 2026-11-28: «تاريخ الرحلة، سعرها بالفرد أو الرحلة كلها
    لجروب، التكلفة، اللي شاملاها وغير شاملاها، الاسم والوصف والمكان ومكان التحرك»). Kept in `details`:
    trip (name), destination, description, meeting_point, start_time, end_time, price_mode person|group,
    persons, max_group, unit_sell, unit_cost, includes, excludes, names_mode one|all. */
export type SimpleTrip = {
  mode: "person" | "group";
  persons: number;
  max: number | null;
  unitSell: number | null;
  unitCost: number | null;
  sell: number | null;
  cost: number | null;
};
export function simpleTrip(d: Readonly<Record<string, string>>): SimpleTrip {
  const mode = d["price_mode"] === "group" ? "group" : "person";
  const persons = Math.max(0, Math.floor(num(d["persons"] ?? "") ?? 0));
  const maxN = num(d["max_group"] ?? "");
  const max = maxN !== null && maxN > 0 ? Math.floor(maxN) : null;
  const unitSell = num(d["unit_sell"] ?? "");
  const unitCost = num(d["unit_cost"] ?? "");
  const times = (u: number | null) =>
    u === null ? null : mode === "person" ? Math.round(u * persons * 100) / 100 : u;
  return {
    mode,
    persons,
    max,
    unitSell,
    unitCost,
    sell: persons > 0 ? times(unitSell) : null,
    cost: persons > 0 ? times(unitCost) : null,
  };
}
/** «رحلة الجفتون · الغردقة · 10 أفراد» */
export function simpleTripTitle(d: Readonly<Record<string, string>>): string {
  const n = simpleTrip(d).persons;
  return [
    (d["trip"] ?? "").trim() || "رحلة",
    (d["destination"] ?? "").trim(),
    n > 0 ? `${n} ${n === 1 ? "فرد" : n === 2 ? "فردين" : n <= 10 ? "أفراد" : "فرد"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
/** What is missing in an outside day trip, or null. */
export function simpleTripProblem(l: ServiceLine): string | null {
  const d = l.details;
  const t = simpleTrip(d);
  if (!l.supplierId) return "اختار شركة الرحلة";
  if ((d["trip"] ?? "").trim().length < 2) return "اكتب اسم الرحلة";
  if (!l.date) return "حدد تاريخ الرحلة";
  if (t.persons < 1) return "اكتب عدد الأفراد";
  if (t.mode === "group" && t.max !== null && t.persons > t.max)
    return `عدد الأفراد (${t.persons}) أكتر من أقصى عدد للجروب (${t.max})`;
  if (t.unitSell === null)
    return t.mode === "person" ? "اكتب سعر البيع للفرد" : "اكتب سعر الرحلة كلها";
  if (t.unitCost === null)
    return t.mode === "person" ? "اكتب التكلفة علينا للفرد" : "اكتب تكلفة الرحلة كلها علينا";
  return null;
}
/** Recomputes another company's day trip: one seat per person (names optional), totals, title. */
export function syncTrip(next: ServiceLine): ServiceLine {
  const d = next.details;
  const t = simpleTrip(d);
  const names = (next.seatNames ?? []).slice(0, t.persons);
  while (names.length < t.persons) names.push("");
  const details: Record<string, string> = {
    ...d,
    pax: t.persons > 0 ? `${t.persons} ${t.persons === 1 ? "فرد" : "أفراد"}` : "",
    adults: String(t.persons),
    children: "0",
    infants: "0",
    pickup: (d["meeting_point"] ?? "").trim(),
    pickup_time: (d["start_time"] ?? "").trim(),
  };
  return {
    ...next,
    details,
    seatNames: names,
    tripPick: undefined,
    pax: null,
    cost: t.cost === null ? "" : String(t.cost),
    sell: t.sell === null ? "" : String(t.sell),
    title: simpleTripTitle(details),
  };
}

export function syncExternal(next: ServiceLine): ServiceLine {
  const f = next.extProgram;
  if (!f) return next;
  const { program, cost } = formProgram(f);
  const raw = next.programPick ?? emptyPick();
  const pk = raw.option < program.options.length ? raw : { ...raw, option: 0 };
  const opt = program.options[pk.option];
  const persons = pickPersons(pk);
  const total = persons > 0 ? pickTotal(program, pk) : null;
  const c = persons > 0 ? pickCost(cost, pk) : null;
  const agreed = num(next.details["agreed_sell"] ?? "");
  const sell = persons > 0 ? (agreed ?? total) : null;
  const details: Record<string, string> = {
    ...next.details,
    option: opt?.name ?? "",
    hotels: staysText(opt),
    room: pickText(pk),
    days: program.days > 0 ? String(program.days) : "",
    nights: program.nights > 0 ? String(program.nights) : "",
    route: program.route,
    airline: program.airline,
    includes: program.includes.join("، "),
  };
  const withD: ServiceLine = { ...next, extProgram: f, details, programPick: pk, pax: null };
  return {
    ...withD,
    cost: c === null ? "" : String(c),
    sell: sell === null ? "" : String(sell),
    title: transportTotals(withD).title,
  };
}

/** What the extras and discounts add to a hotel line (same sums as ops_private.ub_addons). */
export function addonsTotals(a: Addons | undefined) {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const list = (a?.extras ?? []).filter((e) => e.name.trim() || e.cost.trim() || e.sell.trim());
  const extrasCost = r2(list.reduce((t, e) => t + (num(e.cost) ?? 0), 0));
  const extrasSell = r2(list.reduce((t, e) => t + (num(e.sell) ?? 0), 0));
  const customerDiscount = num(a?.customerDiscount ?? "") ?? 0;
  const supplierDiscount = num(a?.supplierDiscount ?? "") ?? 0;
  return {
    count: list.length,
    extrasCost,
    extrasSell,
    customerDiscount,
    supplierDiscount,
    sellDelta: r2(extrasSell - customerDiscount),
    costDelta: r2(extrasCost - supplierDiscount),
    any: list.length > 0 || customerDiscount > 0 || supplierDiscount > 0,
  };
}

/** The first thing wrong in the extras / discounts, or null. */
export function addonsProblem(a: Addons | undefined): string | null {
  for (const e of a?.extras ?? []) {
    if (!e.name.trim() && !e.cost.trim() && !e.sell.trim()) continue;
    if (!e.name.trim()) return "اكتب اسم كل إضافة";
    const c = num(e.cost);
    const v = num(e.sell);
    if (c === null || c < 0) return `اكتب تكلفة «${e.name.trim()}» (صفر لو ببلاش)`;
    if (v === null || v < 0) return `اكتب سعر بيع «${e.name.trim()}» (صفر لو ببلاش)`;
  }
  const cd = a?.customerDiscount.trim() ? num(a.customerDiscount) : 0;
  const sd = a?.supplierDiscount.trim() ? num(a.supplierDiscount) : 0;
  if (cd === null || cd < 0) return "خصم العميل لازم يبقى رقم";
  if (sd === null || sd < 0) return "خصم المورد لازم يبقى رقم";
  return null;
}

export function addonsPayload(a: Addons | undefined) {
  const t = addonsTotals(a);
  if (!t.any) return undefined;
  return {
    extras: (a?.extras ?? [])
      .filter((e) => e.name.trim())
      .map((e) => ({ name: e.name.trim(), cost: num(e.cost) ?? 0, sell: num(e.sell) ?? 0 })),
    customer_discount: t.customerDiscount,
    supplier_discount: t.supplierDiscount,
    ...(t.customerDiscount > 0 && a?.customerDiscountReason?.trim()
      ? { customer_discount_reason: a.customerDiscountReason.trim() }
      : {}),
    ...(t.supplierDiscount > 0 && a?.supplierDiscountReason?.trim()
      ? { supplier_discount_reason: a.supplierDiscountReason.trim() }
      : {}),
  };
}

/** Selling total of a line (null while unknown) and its currency. */
export function lineTotal(
  l: Line,
  pax: readonly Pax[],
): { amount: number | null; currency: string } {
  if (l.type === "hotel") {
    const base = num(l.sold) ?? l.quoted.total;
    const add = addonsTotals(l.addons).sellDelta;
    return {
      amount: base === null ? null : Math.round((base + add) * 100) / 100,
      currency: l.currency,
    };
  }
  if (l.type === "external_hotel") {
    const t = extTotals(l);
    const add = addonsTotals(l.addons).sellDelta;
    return {
      amount: t.complete ? Math.round((t.sell + add) * 100) / 100 : null,
      currency: l.currency,
    };
  }
  const base = serviceBase(l, pax);
  if (base.amount === null) return base;
  // the extras and the customer's discount are part of what he pays (owner 2026-12-11)
  return {
    amount: Math.round((base.amount + addonsTotals(l.addons).sellDelta) * 100) / 100,
    currency: base.currency,
  };
}

/** A service's price before its extras / discounts. */
function serviceBase(
  l: ServiceLine,
  pax: readonly Pax[],
): { amount: number | null; currency: string } {
  const persons = (l.pax ?? pax.map((p) => p.key)).length;
  const typed = num(l.sell);
  if (typed !== null) return { amount: typed, currency: l.offer?.currency ?? l.currency };
  if (l.source === "offer" && l.offerId && l.offer?.trip && l.tripPick)
    return { amount: tripTotal(l.offer.trip, l.tripPick), currency: l.offer.currency };
  if (l.source === "offer" && l.offerId && l.offer?.program && l.programPick)
    return { amount: pickTotal(l.offer.program, l.programPick), currency: l.offer.currency };
  if (l.source === "offer" && l.offerId && l.offer)
    return {
      amount: l.offer.sell * (l.offer.pricing === "person" ? persons : 1),
      currency: l.offer.currency,
    };
  return { amount: null, currency: l.currency };
}

/** Totals by currency for the summary. */
export function totals(lines: readonly Line[], pax: readonly Pax[]) {
  const by: Record<string, number> = {};
  let unknown = false;
  for (const l of lines) {
    const t = lineTotal(l, pax);
    if (t.amount === null) unknown = true;
    else by[t.currency] = Math.round(((by[t.currency] ?? 0) + t.amount) * 100) / 100;
  }
  return { by, unknown };
}

export const lineTitle = (l: Line) =>
  l.type === "hotel"
    ? "فندق"
    : l.type === "external_hotel"
      ? "فندق خارجي"
      : (NB_LABEL[l.kind as NbKind] ?? "خدمة");

/** First problem that stops the booking, in the order the agent fills the page. */
export function firstProblem(
  customer: CustomerState | null,
  pax: readonly Pax[],
  lines: readonly Line[],
  opts: { allowBelow?: boolean } = {},
): string | null {
  if (!customer) return "اختار الجهة اللي الحجز تابع ليها (شركة أو هيئة أو فرد) أو سجّلها";
  if (customer.mode === "new") {
    if (!phoneOk(customer.phone)) return "اكتب رقم تليفون العميل";
    if (customer.name.trim().length < 2) return "اكتب اسم العميل";
  }
  // names are optional (owner, 2026-11-16): the receiver and the people with him are counted
  // even without names; a child always needs an age (hotels price children by age)
  let kid = 0;
  for (const [i, p] of pax.entries()) {
    if (p.type === "child") kid++;
    const who =
      p.name.trim() ||
      (p.type === "child" ? `الطفل ${kid}` : i === 0 ? "اسم العميل" : `الفرد ${i + 1}`);
    // a one-letter / digit name is a slip (often the child's age typed in the name box): say WHO by place
    // and what was typed (fix 2026-11-27: «اكتب اسم 5 كامل» named the person by the wrong text)
    const place = p.type === "child" ? `الطفل ${kid}` : i === 0 ? "مستلم الخدمة" : `الفرد ${i + 1}`;
    const typed = p.name.trim();
    if (typed && (typed.length < 2 || /^[\d٠-٩.,]+$/.test(typed)))
      return /^[\d٠-٩.,]+$/.test(typed)
        ? `في خانة اسم ${place} مكتوب رقم («${typed}») — اكتب الاسم أو امسحه${p.type === "child" ? "، والسن ليه خانة لوحده" : ""}`
        : `اسم ${place} («${typed}») قصير — اكتبه كامل أو امسحه`;
    if (p.phone.trim() && !phoneOk(p.phone)) return `تليفون ${who} مش مظبوط (أو سيبه فاضي)`;
    if (p.type === "child") {
      const a = Number(p.age);
      if (p.age.trim() === "" || !(a >= 0 && a <= 17.99)) return `اكتب سن ${who}`;
    }
  }
  if (lines.length === 0) return "اختار خدمة واحدة على الأقل (فندق، نقل، طيران…)";
  for (const l of lines) {
    const t = lineTitle(l);
    if (l.type === "hotel") {
      if (!l.hotelId) return "اختار الفندق";
      if (!(l.checkOut > l.checkIn)) return "تاريخ المغادرة لازم يكون بعد الوصول";
      if (!l.rooms.some((r) => r.qty > 0)) return "اختار الغرف";
      if (!l.quoted.ready) return "لسه بنحسب سعر الفندق…";
      if (l.quoted.total === null) return "في غرفة أو طفل مالوش سعر في الفترة دي";
      // only when there are NAMED adults (owner 2026-11-15); a booked hotel whose rooms carry no names yet comes
      // back with one empty traveller — a discount or any change must not stop on it (owner 2026-11-25)
      const adults = pax.filter((p) => p.type === "adult" && p.name.trim() !== "");
      if (adults.length > 0 && !adults.some((p) => l.assign[p.key])) return "سكّن فرد بالغ في غرفة";
      const oneph = l.roomMode === "one" ? (l.oneRoom?.phone.trim() ?? "") : "";
      if (oneph && !phoneOk(oneph)) return "تليفون اسم الغرف مش مظبوط (أو سيبه فاضي)";
      for (const [i, s] of roomSlots(l.rooms).entries()) {
        if (l.roomMode === "one") break;
        const ph = l.roomInfo?.[s.slot]?.phone.trim() ?? "";
        if (ph && !phoneOk(ph)) return `تليفون الغرفة ${i + 1} مش مظبوط (أو سيبه فاضي)`;
      }
      const ap = addonsProblem(l.addons);
      if (ap) return ap;
      const base = num(l.sold) ?? l.quoted.total ?? 0;
      if (base + addonsTotals(l.addons).sellDelta < 0) return "خصم العميل أكبر من سعر الفندق";
    } else if (l.type === "external_hotel") {
      // a hotel we don't have is typed by name and registered as a supplier when booking (owner 2026-11-27)
      if (l.channel === "direct" && !l.hotelId) {
        if (!l.hotelName.trim()) return "اكتب اسم الفندق اللي هنحجز منه مباشر";
        if (!phoneOk(l.contactPhone ?? ""))
          return `اكتب تليفون التواصل مع «${l.hotelName.trim()}» (فندق جديد هيتسجل كمورد)`;
      }
      if (l.channel === "intermediary" && !l.supplierId) return "اختار الشركة الوسيط";
      if (l.hotelName.trim().length < 2) return "اكتب اسم الفندق الخارجي";
      if (!(l.checkOut > l.checkIn)) return "تاريخ المغادرة لازم يكون بعد الوصول";
      if (l.rooms.length === 0) return "ضيف نوع غرفة في الفندق الخارجي";
      for (const r of l.rooms) {
        const w = r.room.trim() || "الغرفة";
        if (!r.room.trim()) return "اختار نوع الغرفة في الفندق الخارجي";
        if (!(r.qty > 0)) return `اكتب عدد غرف «${w}»`;
        if (num(r.cost) === null) return `اكتب تكلفة الليلة لغرفة «${w}»`;
        const v = num(r.sell);
        if (v === null || v <= 0) return `اكتب سعر بيع الليلة لغرفة «${w}»`;
        const vw = num(r.sellWeekend ?? "");
        if ((r.sellWeekend ?? "").trim() && (vw === null || vw <= 0))
          return `سعر بيع ليلة الويك إند لغرفة «${w}» مش مظبوط`;
        if ((r.costWeekend ?? "").trim() && num(r.costWeekend ?? "") === null)
          return `تكلفة ليلة الويك إند لغرفة «${w}» مش مظبوطة`;
      }
      // a child added on the sheet needs its age (outside hotels price children by age)
      for (const r of l.rooms)
        if ((r.children ?? []).slice(0, r.qty).some((u) => u.some((x) => !Number.isFinite(x))))
          return `اكتب سن كل طفل في غرف «${r.room.trim() || "الغرفة"}»`;
      const anyKids = l.rooms.some((r) => extChildrenPayload(r).some((u) => u.length > 0));
      if (anyKids) {
        if (!l.childPolicy || l.childPolicy.rules.length === 0)
          return `اكتب سياسة الأطفال اللي الشركة قالتها (${t})`;
        const pp = policyProblem(l.childPolicy);
        if (pp) return `سياسة الأطفال: ${pp}`;
        const kp = extTotals(l).kids.problem;
        if (kp) return kp;
      }
      const ap = addonsProblem(l.addons);
      if (ap) return ap;
      const et = extTotals(l);
      const at = addonsTotals(l.addons);
      if (et.sell + at.sellDelta < 0) return "خصم العميل أكبر من سعر الفندق";
      if (et.cost + at.costDelta < 0) return "خصم الفندق أكبر من التكلفة";
    } else {
      if (!l.date) return `حدد تاريخ ${t}`;
      if (l.pax && l.pax.length === 0) return `اختار المسافرين في ${t}`;
      if (l.source === "offer" && !l.offerId) return `اختار عرض ${t} أو «خارجي»`;
      if (l.source === "offer" && l.offer?.trip) {
        const pk = l.tripPick;
        if (!pk || tripPersons(pk) === 0) return `اختار عدد الأفراد في ${t}`;
        if (tripTotal(l.offer.trip, pk) === null) return `الاختيار ده مالوش سعر لكل الأفراد (${t})`;
      }
      if (l.source === "manual" && l.kind === "daytrip" && l.extTrip) {
        const why = simpleTripProblem(l);
        if (why) return `${why} (${t})`;
      }
      if (l.source === "offer" && l.offer?.program) {
        const pk = l.programPick;
        const persons = pk ? pickPersons(pk) : 0;
        if (!pk || persons === 0) return `اختار عدد الأفراد في كل غرفة (${t})`;
        if (pickTotal(l.offer.program, pk) === null)
          return `في غرفة مالهاش سعر في الاختيار ده (${t})`;
        if ((l.seatNames?.length ?? 0) !== persons) return `اكتب اسم كل فرد في ${t}`;
        if (l.seatNames?.some((n) => n.trim().length < 2))
          return `اكتب اسم كل فرد زي الباسبور (${t})`;
      }
      if (l.source === "manual" && (l.kind === "umrah" || l.kind === "hajj") && l.extProgram) {
        const pk = l.programPick;
        const persons = pk ? pickPersons(pk) : 0;
        if (!l.supplierId) return `اختار شركة ${t}`;
        if ((l.details["program"] ?? "").trim().length < 2) return `اكتب اسم برنامج ${t}`;
        if (!pk || persons === 0) return `اختار عدد الأفراد في كل غرفة (${t})`;
        if (num(l.sell) === null) return `اكتب سعر البيع لكل غرفة اخترتها (${t})`;
        if (num(l.cost) === null) return `اكتب سعر الشركة لكل غرفة اخترتها (${t})`;
        if ((l.seatNames?.length ?? 0) !== persons) return `اكتب اسم كل فرد في ${t}`;
        if (l.seatNames?.some((n) => n.trim().length < 2))
          return `اكتب اسم كل فرد زي الباسبور (${t})`;
      }
      if (l.pax && new Set(l.pax).size !== l.pax.length) return `نفس المسافر مكرر في ${t}`;
      {
        const ap = addonsProblem(l.addons);
        if (ap) return ap;
        const b = serviceBase(l, pax).amount;
        if (b !== null && b + addonsTotals(l.addons).sellDelta < 0)
          return `خصم العميل أكبر من سعر ${t}`;
      }
      if (l.source === "manual" && l.kind === "visa" && l.seatNames) {
        const d = l.details;
        if (!d["country"]?.trim()) return "اكتب دولة التأشيرة";
        if (!l.supplierId) return "اختار شركة التأشيرات";
        if (!d["visa_type"]?.trim()) return "اختار نوع التأشيرة";
        if (num(d["seat_cost"] ?? "") === null && num(d["seat_price"] ?? "") === null)
          return "اكتب سعر التأشيرة";
        if (num(d["seat_sell"] ?? "") === null) return "اكتب سعر بيع التأشيرة";
        if (l.seatNames.length === 0) return "اختار عدد التأشيرات";
        if (l.seatNames.some((n) => n.trim().length < 2)) return "اكتب اسم كل متقدم زي الباسبور";
      }
      if (l.source === "manual" && (l.kind === "transport" || l.kind === "flight")) {
        const d = l.details;
        const fl = l.kind === "flight";
        if (!d["from"]?.trim() || !d["to"]?.trim())
          return fl ? "اكتب خط الطيران (من / إلى)" : "اكتب طريق النقل (من / إلى)";
        if (!l.supplierId) {
          if (fl) return "اختار شركة الطيران / الحجز";
          const bad = newCompanyProblem(l.newCompany);
          if (bad) return bad;
        }
        if (d["trip"] === "round" && !(d["return_date"] && d["return_date"] >= l.date))
          return "حدد تاريخ العودة";
        if (num(d["seat_cost"] ?? "") === null && num(d["seat_price"] ?? "") === null)
          return fl ? "اكتب سعر التذكرة" : "اكتب سعر الكرسي";
        if (num(d["seat_sell"] ?? "") === null)
          return fl ? "اكتب سعر بيع التذكرة" : "اكتب سعر بيع الكرسي";
        if (l.seatNames && l.seatNames.length === 0)
          return fl ? "اختار عدد التذاكر" : "اختار عدد الكراسي";
        // tickets are issued per passport name; transport seats may stay unnamed (one name is enough)
        if (fl && l.seatNames?.some((n) => n.trim().length < 2))
          return "اكتب اسم كل تذكرة زي الباسبور";
        if (!fl && l.seatNames?.some((n) => n.trim().length === 1)) return "اسم الكرسي قصير أوي";
      }
      if (l.source === "manual") {
        if (!l.supplierId) return `اختار الشركة المقدمة لـ${t}`;
        if (l.title.trim().length < 2) return `اكتب وصف ${t}`;
        if (num(l.cost) === null) return `اكتب تكلفة ${t}`;
        const s = num(l.sell);
        if (s === null || s <= 0) return `اكتب سعر بيع ${t}`;
      }
    }
    if (!opts.allowBelow) {
      const below = linePriceIssues(l, pax)[0];
      if (below) return below;
    }
  }
  return null;
}

/** Prices under the minimum / under cost on a line (owner 2026-11-18: allowed with a reason — the
    booking is then held until the general manager approves; `ops_private.below_gate`). */
/** The GM's minimum profit per outside kind, in pounds (`min_margins`); 0 / missing = none. */
export type MarginAmounts = Readonly<Record<string, number>>;

/**
 * The page's mirror of `ops_private.margin_gate` (owner 2026-11-19: the warning must follow the price as it is
 * typed): outside hotel = per room per night,
 * flight / transport / visa / programs / day trips = per person (tickets / seats when named), other = per
 * booking. Pounds only — another currency is left to the server.
 */
export function marginIssue(l: Line, pax: readonly Pax[], margins: MarginAmounts): string | null {
  if (l.type === "hotel") return null;
  if (l.type === "service" && (l.source !== "manual" || l.offerId)) return null;
  if (l.currency !== "EGP") return null;
  const kind = l.type === "external_hotel" ? "hotel" : l.kind;
  const amount = margins[kind] ?? 0;
  if (amount <= 0) return null;
  let cost: number | null;
  let sell: number | null;
  let persons = Math.max(1, (l.pax ?? pax.map((p) => p.key)).length);
  let nights = 1;
  if (l.type === "external_hotel") {
    const t = extTotals(l);
    if (!t.complete) return null;
    const a = addonsTotals(l.addons);
    cost = t.cost + a.costDelta;
    sell = t.sell + a.sellDelta;
    // per ROOM per night (owner 2026-11-19); `persons` holds the rooms here
    persons = Math.max(
      1,
      l.rooms.reduce((x, r) => x + Math.max(0, r.qty), 0),
    );
    nights = Math.max(1, extNights(l.checkIn, l.checkOut));
  } else {
    const at = addonsTotals(l.addons);
    const c0 = num(l.cost);
    const s0 = num(l.sell);
    // the minimum profit is judged on the prices after the extras and both discounts (owner 2026-12-11)
    cost = c0 === null ? null : c0 + at.costDelta;
    sell = s0 === null ? null : s0 + at.sellDelta;
    if (l.seatNames?.length) persons = l.seatNames.length;
    if (kind === "other") {
      persons = 1;
    }
  }
  if (cost === null || sell === null) return null;
  const need = Math.round(amount * persons * nights * 100) / 100;
  const profit = Math.round((sell - cost) * 100) / 100;
  if (profit >= need) return null;
  // no profit figures on booking screens (owner 2026-11-27): only how much to raise the price
  return `سعر البيع في ${lineTitle(l)} أقل من المسموح: زوّد البيع ${Math.ceil(need - profit)} ج أو اطلب موافقة المدير العام`;
}

export function linePriceIssues(
  l: Line,
  pax: readonly Pax[],
  margins: MarginAmounts = {},
): string[] {
  const out: string[] = [];
  const t = lineTitle(l);
  if (l.type === "hotel") {
    const sold = num(l.sold);
    const low = unitsUnderMin(l);
    if (low.length) out.push(`سعر ${low.join("، ")} في الليلة أقل من الحد الأدنى للبيع`);
    else if (sold !== null && l.quoted.min !== null && sold < l.quoted.min)
      out.push("سعر الفندق أقل من الحد الأدنى للبيع");
    else {
      // a customer discount under the minimum needs the GM too (owner 2026-11-18); extras count at their price.
      // What the hotel takes off our cost lowers the floor by the same amount (owner 2026-11-25: «خصم الفندق
      // يخصم من التكلفة ويكون ذكي») — the profit the minimum protects is still there.
      const at = addonsTotals(l.addons);
      const base = sold ?? l.quoted.total;
      if (at.customerDiscount > 0 && base !== null && l.quoted.min !== null) {
        const r2 = (x: number) => Math.round(x * 100) / 100;
        const after = r2(base + at.sellDelta);
        const floor = r2(l.quoted.min + at.extrasSell - at.supplierDiscount);
        if (after < floor - 0.001)
          out.push(
            `بعد خصم العميل سعر الفندق ${after} أقل من الحد الأدنى ${floor}` +
              (at.supplierDiscount > 0 ? ` (بعد خصم الفندق ${at.supplierDiscount})` : ""),
          );
      }
    }
  } else if (l.type === "external_hotel") {
    for (const r of l.rooms) {
      const w = r.room.trim() || "الغرفة";
      const v = num(r.sell);
      if (v !== null && v < (num(r.cost) ?? 0)) out.push(`سعر بيع «${w}» أقل من التكلفة`);
      const vw = num(r.sellWeekend ?? "");
      if (v !== null && (vw ?? v) < (num(r.costWeekend ?? "") ?? num(r.cost) ?? 0))
        out.push(`سعر بيع ليلة الويك إند في «${w}» أقل من التكلفة`);
    }
    const et = extTotals(l);
    const at = addonsTotals(l.addons);
    if (out.length === 0 && et.sell + at.sellDelta < et.cost + at.costDelta)
      out.push("بعد الإضافات والخصومات سعر البيع أقل من التكلفة");
  } else {
    if (l.source === "manual" && l.kind === "daytrip" && l.extTrip) {
      if (num(l.sell) !== null && num(l.cost) !== null && num(l.sell)! < num(l.cost)!)
        out.push(`سعر البيع أقل من التكلفة علينا (${t})`);
    } else if (l.source === "manual") {
      const s = num(l.sell);
      if (s !== null && s < (num(l.cost) ?? 0)) out.push(`سعر بيع ${t} أقل من التكلفة`);
    } else if (l.offer && num(l.sell) !== null && l.offer.min !== null) {
      const persons = (l.pax ?? pax.map((p) => p.key)).length;
      const min = l.offer.min * (l.offer.pricing === "person" ? persons : 1);
      if ((num(l.sell) ?? 0) < min) out.push(`سعر ${t} أقل من الحد الأدنى للعرض`);
    }
    {
      const at = addonsTotals(l.addons);
      const r2 = (x: number) => Math.round(x * 100) / 100;
      if (at.any && !out.length) {
        const s = num(l.sell);
        const c = num(l.cost);
        // outside line: after the extras and discounts the sell may not fall under the cost
        if (
          l.source === "manual" &&
          s !== null &&
          c !== null &&
          r2(s + at.sellDelta) < r2(c + at.costDelta)
        )
          out.push(`بعد الإضافات والخصومات سعر بيع ${t} أقل من التكلفة`);
        // an offer: the customer's discount may not take the sell under the offer's minimum (the supplier's
        // discount lowers that floor by the same amount, like a hotel)
        if (
          l.source === "offer" &&
          l.offer &&
          !l.offer.trip &&
          !l.offer.program &&
          l.offer.min !== null &&
          at.customerDiscount > 0
        ) {
          const mult = l.offer.pricing === "person" ? (l.pax ?? pax.map((p) => p.key)).length : 1;
          const base = s ?? l.offer.sell * mult;
          const floor = r2(l.offer.min * mult + at.extrasSell - at.supplierDiscount);
          if (r2(base + at.sellDelta) < floor)
            out.push(`بعد خصم العميل سعر ${t} أقل من الحد الأدنى للعرض (${floor})`);
        }
      }
    }
  }
  const m = out.length ? null : marginIssue(l, pax, margins);
  if (m) out.push(m);
  return out;
}

/** Every under-price issue of the booking. */
export const belowIssues = (
  lines: readonly Line[],
  pax: readonly Pax[],
  margins: MarginAmounts = {},
) => lines.flatMap((l) => linePriceIssues(l, pax, margins));

/** The payload of public.unified_booking_create (passengers by index). */
export function buildPayload(args: {
  key: string;
  currency: string;
  notes: string;
  customer: CustomerState;
  pax: readonly Pax[];
  lines: readonly Line[];
  /** payment plan per line (by key) and the payments made now */
  pay?:
    | {
        lines: Record<
          number,
          { arrival: number; hotel: number; box?: string; supplier_now?: number }
        >;
        group: Json;
      }
    | undefined;
}): Json {
  // everybody is sent, named or not: the head count and children's ages count (owner 2026-11-16)
  const named = args.pax;
  const index = new Map(named.map((p, i) => [p.key, i]));
  const idx = (keys: readonly number[] | null) =>
    (keys ?? named.map((p) => p.key)).map((k) => index.get(k)).filter((i) => i !== undefined);
  const lines = args.lines.map((l) => {
    if (l.type === "hotel") {
      return {
        type: "hotel",
        hotel_id: l.hotelId,
        check_in: l.checkIn,
        check_out: l.checkOut,
        meal_plan: l.meal,
        currency: l.currency,
        sell_total: hasUnits(l) ? null : num(l.sold),
        addons: addonsPayload(l.addons),
        rooms: l.rooms
          .filter((r) => r.qty > 0)
          .map((r) => ({
            room_type_id: r.id,
            qty: r.qty,
            ...unitField(l, r.id),
            guests: Array.from({ length: r.qty }, (_, n) =>
              named
                .filter((p) => l.assign[p.key] === slotId(r.id, n + 1))
                .map((p) => index.get(p.key)!),
            ),
            ...(l.roomInfo || l.roomMode === "one"
              ? {
                  info: Array.from({ length: r.qty }, (_, n) => {
                    const x = l.roomInfo?.[slotId(r.id, n + 1)];
                    const one = l.roomMode === "one";
                    return {
                      name: one
                        ? l.oneRoom?.name.trim() || args.pax[0]?.name.trim() || ""
                        : (x?.name.trim() ?? ""),
                      phone: one
                        ? l.oneRoom?.phone.trim() || args.pax[0]?.phone.trim() || ""
                        : (x?.phone.trim() ?? ""),
                      notes: x?.notes.trim() ?? "",
                    };
                  }),
                }
              : {}),
          })),
      };
    }
    if (l.type === "external_hotel") {
      const t = extTotals(l);
      return {
        type: "external_hotel",
        channel: l.channel,
        hotel_id: l.channel === "direct" ? l.hotelId : "",
        supplier_id: l.channel === "intermediary" ? l.supplierId : "",
        hotel_name: l.hotelName.trim(),
        city: l.city.trim(),
        address: l.address.trim(),
        check_in: l.checkIn,
        check_out: l.checkOut,
        meal_plan: l.meal,
        rooms_text: extRoomsText(l.rooms),
        room_lines: l.rooms.map((r) => extRoomLine(r)),
        weekend_days: l.weekendDays ?? EXT_WEEKEND,
        ...(extPolicyPayload(l.childPolicy)
          ? { child_policy: extPolicyPayload(l.childPolicy) }
          : {}),
        currency: l.currency,
        // the server works these out again from room_lines and addons
        cost: t.cost,
        sell: t.sell,
        addons: addonsPayload(l.addons),
        passengers: idx(l.pax),
      };
    }
    const clean = Object.fromEntries(
      Object.entries(l.details)
        .map(([k, v]) => [k, v.trim()] as const)
        .filter(([, v]) => v !== ""),
    );
    return l.source === "offer"
      ? {
          type: "service",
          offer_id: l.offerId,
          service_date: l.date,
          sell: num(l.sell),
          details: clean,
          ...(addonsPayload(l.addons) ? { addons: addonsPayload(l.addons) } : {}),
          ...(l.tripPick
            ? {
                trip: l.tripPick,
                seat_names: (l.seatNames ?? []).map((n) => n.trim()),
                passengers: idx(
                  named
                    .filter((p) =>
                      (l.seatNames ?? []).some((n) => n.trim() && n.trim() === p.name.trim()),
                    )
                    .map((p) => p.key),
                ),
              }
            : l.programPick && l.seatNames
              ? {
                  program: l.programPick,
                  seat_names: l.seatNames.map((n) => n.trim()),
                  passengers: idx(
                    named
                      .filter((p) =>
                        l.seatNames!.some((n) => n.trim() && n.trim() === p.name.trim()),
                      )
                      .map((p) => p.key),
                  ),
                }
              : { passengers: idx(l.pax) }),
        }
      : {
          type: "service",
          kind: l.kind,
          supplier_id: l.supplierId,
          title: l.title.trim(),
          service_date: l.date,
          currency: l.currency,
          cost: num(l.cost),
          sell: num(l.sell),
          details: clean,
          ...(addonsPayload(l.addons) ? { addons: addonsPayload(l.addons) } : {}),
          ...(l.seatNames
            ? {
                seat_names: l.seatNames.map((n) => n.trim()),
                // passengers sitting on a seat (by name), so they stay linked to this booking
                passengers: idx(
                  named
                    .filter((p) => l.seatNames!.some((n) => n.trim() && n.trim() === p.name.trim()))
                    .map((p) => p.key),
                ),
              }
            : { passengers: idx(l.pax) }),
        };
  });
  const c = args.customer;
  return {
    idem_key: args.key,
    currency: args.currency,
    notes: args.notes.trim(),
    ...(c.mode === "existing"
      ? { customer_id: c.id }
      : { new_customer: { name: c.name.trim(), phone: c.phone.trim(), kind: c.kind } }),
    passengers: named.map((p) => ({
      name: p.name.trim(),
      phone: p.phone.trim(),
      type: p.type,
      ...(p.type === "child" ? { age: Number(p.age) } : {}),
    })),
    ...(args.pax[0]?.name.trim()
      ? { receiver: { name: args.pax[0].name.trim(), phone: args.pax[0].phone.trim() } }
      : {}),
    lines: lines.map((x, i) => {
      const src = args.lines[i]!;
      const part = args.pay?.lines[src.key];
      const no = src.confirmationNo?.trim() ?? "";
      const y =
        src.supplierConfirmed || no
          ? { ...x, supplier_confirmed: true, ...(no ? { confirmation_no: no } : {}) }
          : x;
      return part && (part.arrival > 0 || part.hotel > 0 || (part.supplier_now ?? 0) > 0)
        ? { ...y, payment: part }
        : y;
    }),
    ...(args.pay ? { payment: args.pay.group } : {}),
  } as unknown as Json;
}

// same folding as the server's route search (`ops_private.ar_fold`)
const norm = (x: string) =>
  x
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
const near = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x !== "" && y !== "" && (x.includes(y) || y.includes(x));
};

/**
 * Pickup points a transport company saved for the typed route. A route saved the other way round
 * (القاهرة ← الغردقة booked as الغردقة ← القاهرة) swaps going and coming back.
 */
export function routeStops(
  services: readonly SupplierService[],
  from: string,
  to: string,
): { go: TransportStop[]; back: TransportStop[] } {
  const routes = services.filter((s) => s.kind === "transport" && s.is_active !== false);
  const split = (s: SupplierService, swap: boolean) => {
    const st = s.stops ?? [];
    const go = st.filter((x) => x.side === (swap ? "back" : "go"));
    const back = st.filter((x) => x.side === (swap ? "go" : "back"));
    return { go, back };
  };
  if (!from.trim() && !to.trim()) {
    // no route typed yet: every pickup point the company has
    const all = routes.flatMap((r) => r.stops ?? []);
    return { go: all.filter((x) => x.side === "go"), back: all.filter((x) => x.side === "back") };
  }
  const same = routes.find((s) => near(s.route_from, from) && near(s.route_to, to));
  if (same) return split(same, false);
  const rev = routes.find((s) => near(s.route_from, to) && near(s.route_to, from));
  if (rev) return split(rev, true);
  const byFrom = routes.find((s) => near(s.route_from, from));
  if (byFrom) return { go: split(byFrom, false).go, back: [] };
  return { go: [], back: [] };
}

/**
 * Does a transport company's route serve the typed route? Its route is optional (owner 2026-12-02):
 * an empty side means any place, so a company with no route serves every route.
 */
export function transportServes(
  r: Pick<SupplierService, "route_from" | "route_to">,
  from: string,
  to: string,
) {
  if (!from.trim() && !to.trim()) return false;
  const ok = (a: string, b: string) => !a.trim() || !b.trim() || near(a, b);
  return (
    (ok(r.route_from, from) && ok(r.route_to, to)) || (ok(r.route_from, to) && ok(r.route_to, from))
  );
}

/** «القاهرة ← دهب», «القاهرة ← أي مكان», or «كل الخطوط» for a company with no route */
export function transportRouteLabel(r: Pick<SupplierService, "route_from" | "route_to">) {
  const a = r.route_from.trim();
  const b = r.route_to.trim();
  if (!a && !b) return "كل الخطوط";
  return `${a || "أي مكان"} ← ${b || "أي مكان"}`;
}

/** Does a supplier's route serve the typed route (either direction)? */
export function routeServes(
  r: Pick<SupplierService, "route_from" | "route_to">,
  from: string,
  to: string,
) {
  if (!from.trim() && !to.trim()) return false;
  const ok = (a: string, b: string) => !b.trim() || near(a, b);
  return (
    (ok(r.route_from, from) && ok(r.route_to, to)) || (ok(r.route_from, to) && ok(r.route_to, from))
  );
}

/**
 * Fixed flights a ticketing company saved for the typed route. A route saved the other way round
 * swaps going and coming back. Nothing typed yet: every flight it has.
 */
export function routeFlights(
  services: readonly SupplierService[],
  from: string,
  to: string,
): { go: FlightSchedule[]; back: FlightSchedule[] } {
  const routes = services.filter((s) => s.kind === "flight" && s.is_active !== false);
  const split = (s: SupplierService, swap: boolean) => {
    const st = s.schedules ?? [];
    return {
      go: st.filter((x) => x.side === (swap ? "back" : "go")),
      back: st.filter((x) => x.side === (swap ? "go" : "back")),
    };
  };
  if (!from.trim() && !to.trim()) {
    const all = routes.flatMap((r) => r.schedules ?? []);
    return { go: all.filter((x) => x.side === "go"), back: all.filter((x) => x.side === "back") };
  }
  const same = routes.find((s) => near(s.route_from, from) && near(s.route_to, to));
  if (same) return split(same, false);
  const rev = routes.find((s) => near(s.route_from, to) && near(s.route_to, from));
  if (rev) return split(rev, true);
  return { go: [], back: [] };
}

/** ISO weekday (1=Mon … 7=Sun) of a yyyy-mm-dd date. */
export const isoDay = (d: string) => {
  const w = new Date(`${d}T00:00:00`).getDay();
  return w === 0 ? 7 : w;
};

/** Does this flight fly on that date? (no days = every day; no date yet = yes) */
export const fliesOn = (f: Pick<FlightSchedule, "days">, date: string) =>
  !date || f.days.length === 0 || f.days.includes(isoDay(date));

/**
 * Company cards in «إنشاء حجز» (owner 2026-11-25: «لما أختار شركة الباقي يختفي عشان الزحمة، ولو شلت الاختيار
 * يرجعوا»): once one is picked only that one shows; with none picked (or the picked one not in the list) all of them.
 */
export function onlyPicked<T extends { party_id: string }>(
  list: readonly T[],
  picked: string,
): T[] {
  const one = picked ? list.find((c) => c.party_id === picked) : undefined;
  return one ? [one] : [...list];
}
