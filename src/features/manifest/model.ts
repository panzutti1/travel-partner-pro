// «كشف الوصول» (manifest) — pure helpers: reading the rows, filters, guest lines, details text,
// grouping by hotel / company, and the rows sent to the hotel (no selling prices, only what the
// guest pays at the hotel).
import { MEAL_PLANS } from "@/features/operations/model";
import {
  SERVICE_FIELDS,
  SERVICE_KINDS,
  type ServiceKindKey,
} from "@/features/hotel-bookings/model";

export type ManifestRoom = {
  code?: string;
  name: string;
  qty: number;
  guest_names?: (string | null)[] | null;
  guest_phones?: (string | null)[] | null;
  guest_notes?: (string | null)[] | null;
  child_ages?: (number | null)[][] | null;
};

export type ManifestRow = {
  reservation_id: string;
  ref: string;
  group_id: string | null;
  kind: "hotel" | "service";
  stage: string;
  service_kind: string;
  external: boolean;
  provider_id: string | null;
  provider: string | null;
  provider_phone: string | null;
  supplier: string | null;
  city: string;
  title: string;
  start: string;
  end: string;
  nights: number;
  meal_plan: string;
  details: Record<string, unknown>;
  persons: number | null;
  names: string[] | null;
  rooms: ManifestRoom[] | string | null;
  confirmation_no: string;
  notes: string;
  customer: string;
  customer_phone: string | null;
  customer_mode: string;
  /** the customer is a person (else a company / organisation) */
  customer_individual?: boolean | null;
  /** company | authority | individual (2026-11-19) */
  customer_kind?: string | null;
  /** how the customer pays what is left (transfer | cash | arrival | hotel | '') and when */
  pay_way?: string | null;
  pay_date?: string | null;
  currency: string;
  due: number;
  paid: number;
  outstanding: number;
  at_hotel: number;
  at_hotel_recorded: boolean;
  /** planned above the booking, not paid yet, and how (transfer | cash | arrival | hotel) — owner 2026-12-16 */
  extra?: number;
  extra_way?: string | null;
  /** rooms of the booking / how many got a سكن-لم يسكن-أجّل mark (hotel bookings only) */
  rooms_total?: number | null;
  rooms_marked?: number | null;
  /** rooms that really checked in (hotel_room_arrivals status in) */
  rooms_in?: number | null;
  /** round-trip transport/flight: the return day and when its leg was executed; `leg` is set on the two rows the client makes of it */
  return_date?: string | null;
  return_in_at?: string | null;
  leg?: "go" | "return";
  on_arrival: number;
  arrival_account: string | null;
  /** children of the booking (owner 2026-11-17): count and the ages known (`ops_private.manifest_kids`) */
  kids?: { count: number; ages: number[] } | null;
  checked_in_at: string | null;
  no_show_at: string | null;
  no_show_note: string;
  created_by_name: string | null;
};

export const typeLabel = (k: string, external = false): string =>
  k === "hotel"
    ? external
      ? "فندق خارجي"
      : "فندق"
    : k in SERVICE_KINDS
      ? SERVICE_KINDS[k as ServiceKindKey]
      : "خدمة";

export const typeOf = (r: Pick<ManifestRow, "service_kind" | "external">) =>
  r.external ? "hotel_external" : r.service_kind || "other";

export const mealText = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;

// ------------------------------------------------------------------ status
export type Status = "awaiting" | "sent" | "coming" | "today" | "late" | "in" | "no_show";
export const STATUS_LABEL: Record<Status, string> = {
  awaiting: "لسه ماتبعتش للمورد",
  sent: "مستني تأكيد المورد",
  coming: "مؤكد — جاي",
  today: "وصوله النهارده",
  late: "مؤكد — اتأخر التسكين",
  in: "اتسكن / اتنفذ",
  no_show: "لم يسكن",
};

export function statusOf(
  r: Pick<ManifestRow, "stage" | "start" | "no_show_at">,
  today: string,
): Status {
  if (r.no_show_at) return "no_show";
  if (r.stage === "checked_in") return "in";
  if (r.stage === "awaiting") return "awaiting";
  if (r.stage === "hotel_confirmation") return "sent";
  if (r.start === today) return "today";
  return r.start < today ? "late" : "coming";
}

/** «تأكيد التسكين» and «لم يسكن» are offered from the arrival day on. */
export const canCheckIn = (r: ManifestRow, today: string) =>
  r.stage === "confirmed" && r.start <= today;
/** What the check-in dialog asks for (owner 2026-11-21): a note always; a collection date, if typed, not in the past. */
export function checkInProblem(
  row: Pick<ManifestRow, "outstanding">,
  note: string,
  date: string,
  today: string,
): string | null {
  if (note.trim().length < 3) return "اكتب ملاحظة التسكين";
  if (row.outstanding > 0.005 && date && date < today)
    return "ميعاد تحصيل الباقي لازم يكون النهارده أو بعده";
  return null;
}
/** Stages a row can be cancelled from (the server's `hb_cancel_settle`). */
export const canCancel = (r: Pick<ManifestRow, "stage">) =>
  r.stage === "hotel_confirmation" || r.stage === "confirmed";
export const canNoShow = (r: ManifestRow, today: string) =>
  (r.stage === "confirmed" || r.stage === "hotel_confirmation") &&
  r.start <= today &&
  !r.no_show_at;

// ------------------------------------------------------------------ guests and details
export type GuestLine = { room: string; names: string; phone: string; kids: string; note: string };

/** The rooms of a hotel line — contracted, or an outside hotel with room lines (owner 2026-11-18). */
export const roomList = (
  r: Pick<ManifestRow, "kind" | "external" | "rooms">,
): ManifestRoom[] | null =>
  Array.isArray(r.rooms) && (r.kind === "hotel" || r.external) ? r.rooms : null;

const clean = (xs: readonly (string | null | undefined)[] | null | undefined) =>
  (xs ?? []).map((x) => (x ?? "").trim());

/** One line per room (hotel) or one line with every traveller (service). */
export function guestLines(r: ManifestRow): GuestLine[] {
  const list = roomList(r);
  if (list) {
    return list.flatMap((rm) => {
      const names = clean(rm.guest_names);
      const phones = clean(rm.guest_phones);
      const notes = clean(rm.guest_notes);
      return Array.from({ length: Math.max(1, rm.qty) }, (_, i) => {
        const ages = (rm.child_ages?.[i] ?? []).filter((a): a is number => a !== null);
        return {
          room: rm.name,
          names: names[i] ?? "",
          phone: phones[i] ?? "",
          kids: ages.length ? ages.map((a) => (a < 2 ? "رضيع" : `طفل ${a} سنة`)).join("، ") : "",
          note: notes[i] ?? "",
        };
      });
    });
  }
  const names = clean(r.names).filter(Boolean);
  const rooms = typeof r.rooms === "string" ? r.rooms : "";
  return [
    {
      room: rooms || (r.persons ? `${r.persons} فرد` : ""),
      names: names.join("، "),
      phone: "",
      kids: "",
      note: "",
    },
  ];
}

export const guestCount = (r: ManifestRow) =>
  roomList(r)
    ? roomList(r)!.reduce((a, x) => a + x.qty, 0)
    : (r.persons ?? clean(r.names).filter(Boolean).length);

const s = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
/** 2026-11-06 → 6/11 */
const day = (v: unknown) => {
  const x = s(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x);
  return m ? `${Number(m[3])}/${Number(m[2])}` : x;
};

/** What the hotel / company needs to know besides names: meals, route, pickups, flights. */
export function detailText(r: ManifestRow): string {
  const d = r.details ?? {};
  if (r.kind === "hotel" || r.external) {
    return [
      `${r.nights} ${r.nights === 1 ? "ليلة" : "ليالي"}`,
      r.meal_plan ? mealText(r.meal_plan) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (r.service_kind === "transport") {
    const go = [s(d["go_place"]), s(d["go_time"]) || s(d["time"])].filter(Boolean).join(" ");
    const back = [s(d["back_place"]), s(d["back_time"])].filter(Boolean).join(" ");
    return [
      [s(d["from"]), s(d["to"])].filter(Boolean).join(" ← "),
      go && `التحرك: ${go}`,
      s(d["go_arrive"]) && `الوصول: ${s(d["go_arrive"])}`,
      s(d["return_date"]) && `العودة ${day(d["return_date"])}${back ? ` (${back})` : ""}`,
      s(d["vehicle"]),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (r.service_kind === "flight") {
    return [
      [s(d["from"]), s(d["to"])].filter(Boolean).join(" ← "),
      [s(d["airline"]), s(d["flight_no"])].filter(Boolean).join(" "),
      s(d["time"]) && `إقلاع ${s(d["time"])}`,
      s(d["return_date"]) && `عودة ${day(d["return_date"])} ${s(d["return_flight_no"])}`.trim(),
      s(d["pnr"]) && `PNR ${s(d["pnr"])}`,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const fields = SERVICE_FIELDS[r.service_kind as ServiceKindKey] ?? [];
  return fields
    .map((f) => s(d[f.key]))
    .filter(Boolean)
    .join(" · ");
}

// ------------------------------------------------------------------ filters
export type DateMode = "arrival" | "stay" | "departure";
export type ManifestFilters = {
  q: string;
  provider: string;
  type: string;
  mode: DateMode;
  status: "" | Status;
  /** داخلي = a contracted hotel; خارجي = a hotel booked outside the system */
  source: "" | "internal" | "external";
  /** مباشر = the customer is a person; وسيط = a company / authority that sends us its clients */
  channel: "" | "direct" | "agent";
  /** the intermediary company (its name), within `channel: "agent"` */
  agent: string;
};
export const emptyFilters = (): ManifestFilters => ({
  q: "",
  provider: "",
  type: "",
  mode: "arrival",
  status: "",
  source: "",
  channel: "",
  agent: "",
});

/** Booked through an intermediary (a company / authority), not directly by a person. */
export const isAgent = (r: Pick<ManifestRow, "customer_individual">) =>
  r.customer_individual === false;

/** The intermediary companies in the rows, most bookings first. */
export function agentList(rows: readonly ManifestRow[]): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows)
    if (isAgent(r) && r.customer) m.set(r.customer, (m.get(r.customer) ?? 0) + 1);
  return [...m]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar"));
}

export const providerKey = (r: ManifestRow) => r.provider_id ?? `name:${r.provider ?? ""}`;

export function filterManifest(
  rows: readonly ManifestRow[],
  f: ManifestFilters,
  from: string,
  to: string,
  today: string,
): ManifestRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.mode === "arrival" && (r.start < from || r.start > to)) return false;
    if (f.mode === "departure" && (r.end < from || r.end > to)) return false;
    if (f.mode === "stay" && (r.start > to || (r.end > r.start ? r.end : r.start) < from))
      return false;
    if (f.provider && providerKey(r) !== f.provider) return false;
    if (f.type && typeOf(r) !== f.type) return false;
    if (f.status && statusOf(r, today) !== f.status) return false;
    if (f.source === "external" && !r.external) return false;
    if (f.source === "internal" && (r.external || r.kind !== "hotel")) return false;
    if (f.channel === "direct" && isAgent(r)) return false;
    if (f.channel === "agent" && (!isAgent(r) || (f.agent && r.customer !== f.agent))) return false;
    if (q) {
      const hay = [
        r.ref,
        r.confirmation_no,
        r.provider,
        r.supplier,
        r.city,
        r.title,
        r.customer,
        r.customer_phone,
        ...guestLines(r).flatMap((g) => [g.names, g.phone]),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export type ProviderGroup = {
  key: string;
  provider: string;
  phone: string | null;
  type: string;
  rows: ManifestRow[];
  rooms: number;
  /** paid at the hotel, per currency */
  atHotel: Record<string, number>;
};

export function byProvider(rows: readonly ManifestRow[]): ProviderGroup[] {
  const m = new Map<string, ProviderGroup>();
  for (const r of rows) {
    const k = providerKey(r);
    const g =
      m.get(k) ??
      ({
        key: k,
        provider: r.provider ?? "—",
        phone: r.provider_phone,
        type: typeOf(r),
        rows: [],
        rooms: 0,
        atHotel: {},
      } satisfies ProviderGroup);
    g.rows.push(r);
    // the same hotel booked contracted and outside is one hotel (owner 2026-11-18)
    if (r.kind === "hotel" && g.type === "hotel_external") g.type = "hotel";
    if (!g.phone && r.provider_phone) g.phone = r.provider_phone;
    g.rooms += guestCount(r);
    if (r.at_hotel > 0) g.atHotel[r.currency] = (g.atHotel[r.currency] ?? 0) + r.at_hotel;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.provider.localeCompare(b.provider, "ar"));
}

// ------------------------------------------------------------------ the sheet sent to the hotel
export const SUPPLIER_HEAD = [
  "الوصول",
  "المغادرة",
  "رقم الحجز",
  "رقم التأكيد",
  "الغرفة / الخدمة",
  "الاسم",
  "التليفون",
  "أطفال",
  "التفاصيل",
  "ملاحظات",
  "يدفع عندكم",
] as const;

/** One line per room / service — never our selling price, only what the guest pays at the hotel. */
export function supplierLines(r: ManifestRow): string[][] {
  const lines = guestLines(r);
  return lines.map((g, i) => [
    r.start,
    r.end,
    r.ref,
    r.confirmation_no,
    g.room || typeLabel(r.service_kind, r.external),
    g.names,
    g.phone,
    g.kids,
    detailText(r),
    g.note || (i === 0 ? r.notes : ""),
    i === 0 && r.at_hotel > 0 && !r.at_hotel_recorded ? `${r.at_hotel} ${r.currency}` : "",
  ]);
}

export function manifestFileName(provider: string, from: string, to: string) {
  const name = provider.replace(/[\\/:*?"<>|]+/g, " ").trim() || "كشف";
  return `كشف وصول - ${name} - ${from}${to !== from ? ` الى ${to}` : ""}`;
}

// ------------------------------------------------------------------ one booking, one row (owner, 2026-11-14)
const money = (n: number, cur: string) =>
  `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${cur}`;

/** Who checks in: the name the rooms are under — one name when every room carries it, else every name;
 *  nobody named yet → the customer. */
export function guestName(r: ManifestRow): string {
  const names = roomList(r) ? roomList(r)!.flatMap((rm) => clean(rm.guest_names)) : clean(r.names);
  const all = uniq(names);
  return all.length ? all.join("، ") : r.customer;
}

/** Who the papers we SEND (hotel / company / transport) are for: the guests' names; with none, the customer's name;
 *  with neither, our company's (owner 2026-12-05, replaces «never the customer» of 2026-12-03). `ours` = our company's
 *  name / phone from the company settings. */
export type PaperFrom = { name: string; phone: string };
const NOBODY: PaperFrom = { name: "", phone: "" };
export function paperGuest(r: ManifestRow, ours: PaperFrom = NOBODY): string {
  const names = roomList(r) ? roomList(r)!.flatMap((rm) => clean(rm.guest_names)) : clean(r.names);
  const all = uniq(names);
  return all.length ? all.join("، ") : paperFallback(r, ours);
}
/** No guest name: the customer's name, and only when there is none, our company's (owner 2026-12-05: «لو اسم الضيف
 *  مش متسجل تخرج باسم العميل، ولو اسم العميل والضيف مش متسجل يخرج باسم شركة لوكيشن»). */
const paperFallback = (r: ManifestRow, ours: PaperFrom) =>
  (r.customer ?? "").trim() || ours.name || "—";

/** How many rooms (hotel) or people / seats (service). */
export const roomsCount = (r: ManifestRow) =>
  roomList(r) ? roomList(r)!.reduce((a, rm) => a + Math.max(0, rm.qty), 0) : guestCount(r) || 1;

/** «2 دبل + 1 تربل», an outside hotel's typed rooms, or the service. */
export function roomTypes(r: ManifestRow): string {
  if (roomList(r)?.length)
    return roomList(r)!
      .map((rm) => `${rm.qty} ${rm.name}`)
      .join(" + ");
  if (typeof r.rooms === "string" && r.rooms.trim()) return r.rooms.trim();
  return typeLabel(r.service_kind, r.external);
}

/** Every note of the booking and its rooms. */
export const allNotes = (r: ManifestRow) =>
  uniq([r.notes, ...guestLines(r).map((g) => g.note)]).join(" · ");

/** The planned extra still expected (none when the customer already paid more than the booking). */
export const extraLeft = (r: Pick<ManifestRow, "outstanding" | "extra">) =>
  r.outstanding >= -0.005 ? Math.max(0, r.extra ?? 0) : 0;

/** «المتبقي» on the lists and sheets (owner 2026-12-16): what is owed + the planned extra. */
export const leftAll = (r: Pick<ManifestRow, "outstanding" | "extra">) =>
  Math.round((Math.max(0, r.outstanding) + extraLeft(r)) * 100) / 100;

/** Still to be paid at the hotel (not recorded yet), the planned extra there included (owner 2026-12-16: the
 *  supplier sees the whole amount to collect). */
export const atHotelLeft = (r: ManifestRow) =>
  Math.round(
    ((r.at_hotel > 0 && !r.at_hotel_recorded
      ? Math.min(r.at_hotel, Math.max(0, r.outstanding))
      : 0) +
      (r.extra_way === "hotel" ? extraLeft(r) : 0)) *
      100,
  ) / 100;

const WAY: Record<string, string> = {
  transfer: "تحويل بنكي",
  cash: "كاش",
  arrival: "خزنة الوصول",
  hotel: "في الفندق",
};

/** How what is left gets paid: at the hotel, into a named cashbox on arrival, by bank / cash later. */
export function restWayText(r: ManifestRow): string {
  if (leftAll(r) <= 0) return "خالص";
  const owed = Math.max(0, r.outstanding);
  const hotelPart = r.at_hotel > 0 && !r.at_hotel_recorded ? Math.min(r.at_hotel, owed) : 0;
  const box = Math.min(cashOnArrival(r), Math.max(0, owed - hotelPart));
  const later = Math.max(0, Math.round((owed - hotelPart - box) * 100) / 100);
  const boxWord = `خزنة ${r.arrival_account ?? "الوصول"}`;
  const parts: [string, number][] = [];
  const add = (w: string, v: number) => {
    if (v <= 0) return;
    const at = parts.find((p) => p[0] === w);
    if (at) at[1] = Math.round((at[1] + v) * 100) / 100;
    else parts.push([w, v]);
  };
  add("في الفندق", hotelPart);
  add(boxWord, box);
  if (later > 0) {
    const w = r.pay_way ?? "";
    add(w === "arrival" ? boxWord : WAY[w] || "لسه ماتحددش", later);
  }
  // the planned extra goes with its own way (owner 2026-12-16)
  const ex = extraLeft(r);
  if (ex > 0) {
    const w = r.extra_way ?? "";
    add(w === "arrival" ? boxWord : WAY[w] || "لسه ماتحددش", ex);
  }
  return parts.length === 1
    ? parts[0]![0]
    : parts.map(([w, v]) => `${w} ${money(v, r.currency)}`).join(" + ");
}

// ------------------------------------------------------------------ children (owner 2026-11-17)
/** How many children the booking has: the server's count, else the ages in the rooms. */
export function kidsCount(r: ManifestRow): number {
  if (r.kids) return Math.max(r.kids.count, r.kids.ages.length);
  if (roomList(r))
    return roomList(r)!.reduce(
      (n, rm) => n + (rm.child_ages ?? []).reduce((m, a) => m + a.length, 0),
      0,
    );
  return 0;
}

const ageWord = (a: number) => (a < 2 ? "رضيع" : String(Math.round(a * 10) / 10));

/** «5، 8، رضيع» — the ages known; «+1 من غير سن» when some ages are missing. */
export function kidsAges(r: ManifestRow): string {
  const ages =
    r.kids?.ages ??
    (roomList(r)
      ? roomList(r)!.flatMap((rm) =>
          (rm.child_ages ?? []).flat().filter((a): a is number => a !== null),
        )
      : []);
  const n = kidsCount(r);
  const known = ages.map(ageWord).join("، ");
  const missing = n - ages.length;
  return missing > 0 && ages.length ? `${known} (+${missing} من غير سن)` : known;
}

/** One phrase for the screen: «2 أطفال (5، 8)». */
export function kidsText(r: ManifestRow): string {
  const n = kidsCount(r);
  if (!n) return "";
  const ages = kidsAges(r);
  return `${n === 1 ? "طفل" : n === 2 ? "طفلين" : `${n} أطفال`}${ages ? ` (${ages})` : ""}`;
}

// ------------------------------------------------------------------ the sheet for the hotel
export const HOTEL_HEAD = [
  "اسم العميل",
  "تاريخ الوصول",
  "تاريخ المغادرة",
  "عدد الليالي",
  "عدد الغرف",
  "نوع الغرف",
  "عدد الأطفال",
  "سن الأطفال",
  "تحصيل عند الوصول",
  "ملاحظات",
] as const;

const uniq = (xs: readonly string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/**
 * What the hotel needs and nothing else, no prices but what the guest pays there. One row per booking; when its
 * rooms are under different names (a group's rooming list) one row per room instead (owner 2026-11-18), the
 * booking's notes and the money to collect on its first row.
 */
export function hotelLines(r: ManifestRow, ours: PaperFrom = NOBODY): string[][] {
  const pay = atHotelLeft(r);
  const payText = pay > 0 ? money(pay, r.currency) : "";
  const list = roomList(r);
  const names = list ? uniq(list.flatMap((rm) => clean(rm.guest_names))) : [];
  if (list && names.length > 1) {
    const rows: string[][] = [];
    for (const rm of list) {
      const nm = clean(rm.guest_names);
      const nt = clean(rm.guest_notes);
      for (let i = 0; i < Math.max(1, rm.qty); i++) {
        const ages = (rm.child_ages?.[i] ?? []).filter((a): a is number => a !== null);
        const first = rows.length === 0;
        rows.push([
          nm[i] || paperFallback(r, ours),
          r.start,
          r.end,
          String(r.nights),
          "1",
          rm.name,
          ages.length ? String(ages.length) : "",
          ages.map(ageWord).join("، "),
          first ? payText : "",
          uniq([first ? r.notes : "", nt[i] ?? ""]).join(" · "),
        ]);
      }
    }
    return rows;
  }
  return [
    [
      paperGuest(r, ours),
      r.start,
      r.end,
      String(r.nights),
      String(roomsCount(r)),
      roomTypes(r),
      kidsCount(r) ? String(kidsCount(r)) : "",
      kidsAges(r),
      payText,
      allNotes(r),
    ],
  ];
}

// ------------------------------------------------------------------ the sheet for us
export const INTERNAL_HEAD = [
  "اسم العميل",
  "نوع العميل",
  "الشركة / العميل",
  "تاريخ الوصول",
  "تاريخ المغادرة",
  "عدد الليالي",
  "عدد الغرف",
  "نوع الغرف",
  "عدد الأطفال",
  "سن الأطفال",
  "إجمالي المدفوع",
  "إجمالي غير مدفوع",
  "تحصيل الباقي",
  "ملاحظات",
] as const;

/** Cash still to be collected on arrival, into the arrival box. */
export const cashOnArrival = (r: ManifestRow) =>
  r.on_arrival > 0 && r.outstanding > 0 ? Math.min(r.on_arrival, r.outstanding) : 0;

/** One row per booking: guest, customer kind and name, stay, rooms, paid / unpaid and how the rest comes. */
export function internalLines(r: ManifestRow): (string | number)[][] {
  return [
    [
      guestName(r),
      r.customer_individual ? "فرد" : r.customer_kind === "authority" ? "هيئة" : "شركة",
      r.customer,
      r.start,
      r.end,
      r.nights,
      roomsCount(r),
      roomTypes(r),
      kidsCount(r) || "",
      kidsAges(r),
      money(r.paid, r.currency),
      money(leftAll(r), r.currency),
      restWayText(r),
      allNotes(r),
    ],
  ];
}

// ------------------------------------------------------------------ the three sections (owner 2026-11-22)
export type Phase = "arrivals" | "running" | "done";
/** كشف الوصول → قيد التنفيذ → المكتملة. A hotel with some rooms in shows in both the arrivals (the rooms left) and the running list. */
export function inPhases(r: ManifestRow, today: string): Phase[] {
  const out = phasesBase(r, today);
  // a ride, a flight, a visa or a day trip is over once it happened (owner 2026-11-25: «ركب خلاص … هتروح على
  // اتنفذ على طول»); hotels and umrah / hajj programs stay «قيد التنفيذ» until their last day
  return QUICK_TABS.includes(tabOf(r)) ? out.map((p) => (p === "running" ? "done" : p)) : out;
}
function phasesBase(r: ManifestRow, today: string): Phase[] {
  if (r.stage === "cancelled" || r.stage === "awaiting")
    return r.stage === "awaiting" ? ["arrivals"] : [];
  // بالوحدة لكل الحجوزات (owner 2026-11-23) — العودة في رحلة رايح جاي بالمرحلة
  const total = r.rooms_total ?? 0;
  const contracted = r.leg !== "return" && total > 0;
  // a booking checked in as a whole (no room-by-room marks) has every unit in — it used to show on none of
  // the three pages (fix 2026-11-27)
  const inCount = r.stage === "checked_in" ? total : (r.rooms_in ?? 0);
  const started = contracted ? inCount > 0 : r.stage === "checked_in";
  const left = contracted ? inCount < total && r.stage !== "checked_in" : !started;
  const out: Phase[] = [];
  if (left) out.push("arrivals");
  // a hotel (contracted or outside) is «مكتملة» from its check-out day itself, not the day after (owner 2026-12-02:
  // «أول ما يوم التشيك أوت يجي تروح مكتملة»); it can still be changed from its page that day. Others: after their end.
  if (started)
    out.push((tabOf(r) === "hotel" ? r.end <= today : r.end < today) ? "done" : "running");
  return out;
}
export const inPhase = (r: ManifestRow, today: string, phase: Phase) =>
  inPhases(r, today).includes(phase);

// ------------------------------------------------------------------ the sheet (owner 2026-11-23)
// «زي شيت كل الحجوزات»: one row per guest + room type (same booking number on each), except a
// booking whose rooms are all under one name, which stays one row.

export type SheetUnit = { code: string; name: string; idx: number };
export type SheetLine = {
  key: string;
  /** the guest of this row («» = no name typed yet) */
  guest: string;
  phone: string;
  count: number;
  /** غرفة / كرسي / تذكرة / فرد */
  unit: string;
  /** room type(s) or what the service is */
  type: string;
  kids: string;
  note: string;
  /** the booked units this row stands for (room type code / name + index inside it) */
  units: SheetUnit[];
  /** the first row of its booking (money is shown there only) */
  first: boolean;
};

/** Hotel rooms (contracted or outside) are counted as rooms; everything else as people. */
export const unitIsRoom = (r: Pick<ManifestRow, "kind" | "external">) =>
  r.kind === "hotel" || !!r.external;

/** What one unit of a service is called. */
export const unitWord = (r: Pick<ManifestRow, "service_kind" | "kind" | "external">) =>
  r.kind === "hotel" || r.external
    ? "غرفة"
    : r.service_kind === "transport"
      ? "كرسي"
      : r.service_kind === "flight"
        ? "تذكرة"
        : r.service_kind === "visa"
          ? "تأشيرة"
          : "فرد";

/** «1 غرفة» · «2 غرفة» · «3 كرسي» */
export const countText = (n: number, unit: string) => `${n} ${unit}`;

const kidsOf = (ages: readonly (number | null)[] | undefined) => {
  const a = (ages ?? []).filter((x): x is number => x !== null);
  return a.length ? a.map((x) => (x < 2 ? "رضيع" : `طفل ${x} سنة`)).join("، ") : "";
};

/** What the service is, for the «النوع» column of a service row. */
export function serviceType(r: ManifestRow): string {
  const d = r.details ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (r.service_kind === "transport")
    return (
      [
        str(d["class"]),
        str(d["trip"]) === "round" ? "ذهاب وعودة" : str(d["trip"]) ? "ذهاب بس" : "",
        str(d["vehicle_type"]) || str(d["vehicle"]),
      ]
        .filter(Boolean)
        .join(" · ") || typeLabel(r.service_kind)
    );
  if (r.service_kind === "flight")
    return [str(d["class"]), str(d["return_date"]) ? "ذهاب وعودة" : "ذهاب بس"]
      .filter(Boolean)
      .join(" · ");
  if (r.service_kind === "visa")
    return (
      [str(d["visa_type"]) || str(d["type"]), str(d["entries"])].filter(Boolean).join(" · ") ||
      "تأشيرة"
    );
  return str(d["option"]) || typeLabel(r.service_kind);
}

export function sheetLines(r: ManifestRow): SheetLine[] {
  const list = roomList(r);
  const lines: Omit<SheetLine, "first">[] = [];
  if (list?.length) {
    const units = list.flatMap((rm) => {
      const names = clean(rm.guest_names);
      const phones = clean(rm.guest_phones);
      const notes = clean(rm.guest_notes);
      return Array.from({ length: Math.max(1, rm.qty) }, (_, i) => ({
        u: { code: rm.code ?? "", name: rm.name, idx: i },
        guest: names[i] ?? "",
        phone: phones[i] ?? "",
        note: notes[i] ?? "",
        kids: kidsOf(rm.child_ages?.[i]),
      }));
    });
    // a room with no name yet is its own row unless no room has a name
    const names = [...new Set(units.map((x) => x.guest))];
    if (names.length <= 1) {
      // the whole booking under one name (or no names yet): one row
      lines.push({
        key: "all",
        guest: names[0] ?? "",
        phone: uniq(units.map((x) => x.phone).filter(Boolean)).join("، "),
        count: units.length,
        unit: "غرفة",
        type: roomTypes(r),
        kids: units
          .map((x) => x.kids)
          .filter(Boolean)
          .join("، "),
        note: uniq(units.map((x) => x.note).filter(Boolean)).join(" · "),
        units: units.map((x) => x.u),
      });
    } else {
      // one row per guest and room type
      const by = new Map<string, typeof units>();
      for (const x of units) {
        const k = `${x.guest}\u0000${x.u.code || x.u.name}`;
        by.set(k, [...(by.get(k) ?? []), x]);
      }
      for (const [k, xs] of by) {
        lines.push({
          key: k,
          guest: xs[0]!.guest,
          phone: uniq(xs.map((x) => x.phone).filter(Boolean)).join("، "),
          count: xs.length,
          unit: "غرفة",
          type: xs[0]!.u.name,
          kids: xs
            .map((x) => x.kids)
            .filter(Boolean)
            .join("، "),
          note: uniq(xs.map((x) => x.note).filter(Boolean)).join(" · "),
          units: xs.map((x) => x.u),
        });
      }
    }
  } else {
    const names = clean(r.names).filter(Boolean);
    const total = Math.max(1, r.persons ?? names.length);
    const unit = unitWord(r);
    const type = r.kind === "hotel" || r.external ? roomTypes(r) : serviceType(r);
    const all = Array.from({ length: total }, (_, i) => ({ code: "", name: "", idx: i }));
    if (uniq(names).length > 1) {
      names.forEach((n, i) =>
        lines.push({
          key: `p${i}`,
          guest: n,
          phone: "",
          count: 1,
          unit,
          type,
          kids: "",
          note: "",
          units: [all[i] ?? { code: "", name: "", idx: i }],
        }),
      );
      // people with no name typed yet
      if (total > names.length)
        lines.push({
          key: "rest",
          guest: "",
          phone: "",
          count: total - names.length,
          unit,
          type,
          kids: "",
          note: "",
          units: all.slice(names.length),
        });
    } else {
      lines.push({
        key: "all",
        guest: names[0] ?? "",
        phone: "",
        count: total,
        unit,
        type,
        kids: kidsText(r),
        note: "",
        units: all,
      });
    }
  }
  return lines.map((l, i) => ({ ...l, first: i === 0 }));
}

// who we bought it from (only when it isn't the hotel / service itself) and what the service is
const foldName = (v: string) =>
  v
    .replace(/\(مورد\)/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);

/** Is the supplier just the hotel's own account (bought direct)? Names may differ a little. */
export function sameParty(a: string, b: string): boolean {
  const x = foldName(a);
  const y = foldName(b);
  if (!x.length || !y.length) return false;
  const shared = x.filter((w) => y.includes(w)).length;
  return shared / Math.min(x.length, y.length) >= 0.6;
}

/**
 * «المورد»: the company in between (empty when bought direct from the hotel); «اسم الخدمة»: the
 * hotel / the service itself.
 */
export function supplierAndService(r: ManifestRow): { supplier: string; service: string } {
  const sup = (r.supplier ?? "").trim();
  if (r.kind === "hotel" || r.external) {
    const hotel = (r.provider ?? r.title ?? "").trim();
    const channel =
      typeof r.details?.["channel"] === "string" ? (r.details["channel"] as string) : "";
    const direct = r.external
      ? channel === "direct" || (channel === "" && sameParty(sup, hotel))
      : !sup || sameParty(sup, hotel);
    return { supplier: direct ? "" : sup, service: hotel };
  }
  return { supplier: sup, service: (r.title ?? "").trim() || typeLabel(r.service_kind) };
}

/** «فندق» / «نقل» / «طيران» … (an outside hotel is still «فندق» here). */
export const serviceKindLabel = (r: Pick<ManifestRow, "kind" | "external" | "service_kind">) =>
  r.kind === "hotel" || r.external ? "فندق" : typeLabel(r.service_kind);

/** شركة / هيئة / فرد */
export const customerKindLabel = (r: Pick<ManifestRow, "customer_kind" | "customer_individual">) =>
  r.customer_kind === "authority"
    ? "هيئة"
    : r.customer_kind === "individual" || r.customer_individual
      ? "فرد"
      : "شركة";

// ------------------------------------------------------------------ the kind tabs (owner 2026-11-25)
// «كشف الوصول جواه مقسوم»: the same manifest, one tab per kind of service with its own words, columns and
// sheet for the supplier. Nothing about the rules changes: «ركب / سافر / حضر / اتسلمت» is the same mark as
// «سكن», «ماحضرش» the same as «لم يسكن».
export type MTab = "all" | "hotel" | "transport" | "flight" | "trip" | "visa" | "pilgrim";
export type RowTab = Exclude<MTab, "all"> | "other";

export function tabOf(r: Pick<ManifestRow, "kind" | "external" | "service_kind">): RowTab {
  if (r.kind === "hotel" || r.external || r.service_kind === "hotel") return "hotel";
  switch (r.service_kind) {
    case "transport":
      return "transport";
    case "flight":
      return "flight";
    case "daytrip":
      return "trip";
    case "visa":
      return "visa";
    case "umrah":
    case "hajj":
      return "pilgrim";
    default:
      return "other";
  }
}
const QUICK_TABS: RowTab[] = ["transport", "flight", "trip", "visa"];

export const TABS: { id: MTab; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "hotel", label: "فنادق" },
  { id: "transport", label: "نقل" },
  { id: "flight", label: "طيران" },
  { id: "trip", label: "رحلات" },
  { id: "visa", label: "تأشيرات" },
  { id: "pilgrim", label: "عمرة وحج" },
];
export const inTab = (r: ManifestRow, tab: MTab) => tab === "all" || tabOf(r) === tab;

export type TabWords = {
  /** the two date columns */
  start: string;
  end: string;
  /** «اسم الخدمة» column */
  service: string;
  type: string;
  /** the extra column (null = none) */
  info: string | null;
  /** the mark: button, the done chip, the not-came mark, the unit-by-unit page */
  act: string;
  done: string;
  noShow: string;
  detail: string;
  /** what the guest pays at the provider */
  atProvider: string;
  /** status cards */
  today: string;
  late: string;
};
const W = (w: TabWords) => w;
export const TAB_WORDS: Record<MTab | "other", TabWords> = {
  all: W({
    start: "البداية",
    end: "النهاية",
    service: "اسم الخدمة",
    type: "النوع",
    info: null,
    act: "تم التنفيذ",
    done: "اتنفذ",
    noShow: "لم يسكن",
    detail: "التنفيذ الفعلي",
    atProvider: "عند المورد",
    today: "وصوله النهارده",
    late: "اتأخر التنفيذ",
  }),
  hotel: W({
    start: "الدخول",
    end: "الخروج",
    service: "الفندق",
    type: "النوع",
    info: null,
    act: "تم التسكين",
    done: "اتسكن",
    noShow: "لم يسكن",
    detail: "التسكين الفعلي (غرفة غرفة)",
    atProvider: "في الفندق",
    today: "وصوله النهارده",
    late: "اتأخر التسكين",
  }),
  transport: W({
    start: "الذهاب",
    end: "العودة",
    service: "الطريق",
    type: "الدرجة / السيارة",
    info: "التحرك والوصول والسائق",
    act: "ركب",
    done: "ركب",
    noShow: "ماحضرش",
    detail: "الركوب الفعلي (كرسي كرسي)",
    atProvider: "عند الشركة",
    today: "رحلات النهارده",
    late: "اتأخر الركوب",
  }),
  flight: W({
    start: "الإقلاع",
    end: "العودة",
    service: "الرحلة",
    type: "الدرجة",
    info: "الطيران",
    act: "سافر",
    done: "سافر",
    noShow: "ماسافرش",
    detail: "السفر الفعلي (تذكرة تذكرة)",
    atProvider: "عند المورد",
    today: "سفر النهارده",
    late: "اتأخر السفر",
  }),
  trip: W({
    start: "يوم الرحلة",
    end: "الانتهاء",
    service: "الرحلة",
    type: "الاختيار",
    info: "التجمع",
    act: "حضر",
    done: "حضر",
    noShow: "ماحضرش",
    detail: "الحضور الفعلي (فرد فرد)",
    atProvider: "عند المورد",
    today: "رحلات النهارده",
    late: "اتأخر الحضور",
  }),
  visa: W({
    start: "السفر المتوقع",
    end: "التسليم",
    service: "الدولة",
    type: "نوع التأشيرة",
    info: "الورق",
    act: "اتسلمت",
    done: "اتسلمت",
    noShow: "اترفضت",
    detail: "التسليم الفعلي (تأشيرة تأشيرة)",
    atProvider: "عند المورد",
    today: "تسليم قريب",
    late: "اتأخر التسليم",
  }),
  pilgrim: W({
    start: "السفر",
    end: "العودة",
    service: "البرنامج",
    type: "الاختيار",
    info: "خط السير",
    act: "سافر",
    done: "سافر",
    noShow: "ماسافرش",
    detail: "السفر الفعلي (فرد فرد)",
    atProvider: "عند المورد",
    today: "سفر النهارده",
    late: "اتأخر السفر",
  }),
  other: W({
    start: "التاريخ",
    end: "النهاية",
    service: "اسم الخدمة",
    type: "النوع",
    info: null,
    act: "تم التنفيذ",
    done: "اتنفذ",
    noShow: "لم يسكن",
    detail: "التنفيذ الفعلي (فرد فرد)",
    atProvider: "عند المورد",
    today: "النهارده",
    late: "اتأخر التنفيذ",
  }),
};
export const rowWords = (r: Pick<ManifestRow, "kind" | "external" | "service_kind">) =>
  TAB_WORDS[tabOf(r)];

/** The extra column of a tab: where and when it leaves and who drives, the flight, the meeting point… */
export function infoText(r: ManifestRow): string {
  const d = r.details ?? {};
  const back = r.leg === "return";
  switch (tabOf(r)) {
    case "transport": {
      const place = back ? s(d["back_place"]) : s(d["go_place"]);
      const time = back ? s(d["back_time"]) : s(d["go_time"]) || s(d["time"]);
      const arrive = back ? s(d["back_arrive"]) : s(d["go_arrive"]);
      const driver = [s(d["driver_name"]), s(d["driver_phone"])].filter(Boolean).join(" ");
      return [
        [place && `التحرك ${place}`, time].filter(Boolean).join(" "),
        arrive && `الوصول ${arrive}`,
        driver && `السائق ${driver}`,
        s(d["supervisor_phone"]) && `المسؤول ${s(d["supervisor_phone"])}`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "flight":
      return [
        back
          ? [s(d["return_airline"]) || s(d["airline"]), s(d["return_flight_no"])]
              .filter(Boolean)
              .join(" ")
          : [s(d["airline"]), s(d["flight_no"])].filter(Boolean).join(" "),
        back ? s(d["return_time"]) : s(d["time"]),
        s(d["pnr"]) && `PNR ${s(d["pnr"])}`,
      ]
        .filter(Boolean)
        .join(" · ");
    case "trip":
      return [s(d["pickup"]) || s(d["meeting_point"]), s(d["pickup_time"]) || s(d["start_time"])]
        .filter(Boolean)
        .join(" ");
    case "visa": {
      const papers = s(d["papers"]).split("|").filter(Boolean);
      return [s(d["entries"]), s(d["stay"]), papers.length ? `الورق: ${papers.join("، ")}` : ""]
        .filter(Boolean)
        .join(" · ");
    }
    case "pilgrim":
      return [s(d["route"]), s(d["airline"]), s(d["hotels"])].filter(Boolean).join(" · ");
    default:
      return "";
  }
}

/** «اسم الخدمة» as the tab reads it: the route for transport / flights, the country for a visa. */
export function tabService(r: ManifestRow, fallback: string): string {
  const d = r.details ?? {};
  const route = (a: string, b: string) => [a, b].filter(Boolean).join(" ← ");
  switch (tabOf(r)) {
    case "transport":
    case "flight":
      return (
        (r.leg === "return" ? route(s(d["to"]), s(d["from"])) : route(s(d["from"]), s(d["to"]))) ||
        fallback
      );
    case "visa":
      return s(d["country"]) || fallback;
    default:
      return fallback;
  }
}

// the sheet for the supplier, by kind
export const TRANSPORT_HEAD = [
  "اسم الراكب",
  "التليفون",
  "الذهاب",
  "العودة",
  "الطريق",
  "عدد الكراسي",
  "الدرجة",
  "التحرك والوصول",
  "السائق / المسؤول",
  "ملاحظات",
] as const;
export const FLIGHT_HEAD = [
  "اسم المسافر (زي الجواز)",
  "الإقلاع",
  "العودة",
  "الخط",
  "الرحلة",
  "التذاكر",
  "الدرجة",
  "PNR",
  "ملاحظات",
] as const;
export const SERVICE_HEAD = ["الاسم", "التاريخ", "الخدمة", "العدد", "التفاصيل", "ملاحظات"] as const;

function namesOf(r: ManifestRow, ours: PaperFrom = NOBODY): string[] {
  const n = clean(r.names ?? []).filter(Boolean);
  return n.length ? n : [paperGuest(r, ours)];
}

export function transportLines(r: ManifestRow, ours: PaperFrom = NOBODY): string[][] {
  const d = r.details ?? {};
  // «مكان التحرك» + «مكان الوصول» each way (owner 2026-11-28)
  const go = [
    s(d["go_place"]) && `التحرك ${s(d["go_place"])}`,
    s(d["go_time"]) || s(d["time"]),
    s(d["go_arrive"]) && `الوصول ${s(d["go_arrive"])}`,
  ]
    .filter(Boolean)
    .join(" ");
  const back = [
    s(d["back_place"]) && `التحرك ${s(d["back_place"])}`,
    s(d["back_time"]),
    s(d["back_arrive"]) && `الوصول ${s(d["back_arrive"])}`,
  ]
    .filter(Boolean)
    .join(" ");
  const who = [
    [s(d["driver_name"]), s(d["driver_phone"])].filter(Boolean).join(" "),
    s(d["supervisor_phone"]) && `المسؤول ${s(d["supervisor_phone"])}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const names = namesOf(r, ours);
  // the phone on the paper is ours, never the customer's
  return names.map((n, i) => [
    n,
    i === 0 ? ours.phone : "",
    r.leg === "return" ? s(d["return_date"]) : r.start,
    s(d["return_date"]),
    [s(d["from"]), s(d["to"])].filter(Boolean).join(" ← "),
    i === 0 ? String(roomsCount(r)) : "",
    s(d["class"]),
    [go, back && `العودة: ${back}`].filter(Boolean).join(" · "),
    i === 0 ? who : "",
    i === 0 ? allNotes(r) : "",
  ]);
}

export function flightLines(r: ManifestRow, ours: PaperFrom = NOBODY): string[][] {
  const d = r.details ?? {};
  const flight = [
    [s(d["airline"]), s(d["flight_no"]), s(d["time"])].filter(Boolean).join(" "),
    s(d["return_date"]) &&
      [s(d["return_flight_no"]), s(d["return_time"])].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(" / ");
  return namesOf(r, ours).map((n, i) => [
    n,
    r.start,
    s(d["return_date"]),
    [s(d["from"]), s(d["to"])].filter(Boolean).join(" ← "),
    flight,
    i === 0 ? String(roomsCount(r)) : "",
    s(d["class"]),
    s(d["pnr"]),
    i === 0 ? allNotes(r) : "",
  ]);
}

export function serviceLines(r: ManifestRow, ours: PaperFrom = NOBODY): string[][] {
  return [
    [
      paperGuest(r, ours),
      r.start,
      (r.title ?? "").trim() || typeLabel(r.service_kind),
      countText(roomsCount(r), unitWord(r)),
      [infoText(r), detailText(r)].filter(Boolean).join(" · "),
      allNotes(r),
    ],
  ];
}

/** The columns and rows the supplier gets for a group, by its kind. */
export function supplierSheet(
  tab: RowTab,
  ours: PaperFrom = NOBODY,
): {
  head: readonly string[];
  lines: (r: ManifestRow) => string[][];
} {
  if (tab === "hotel") return { head: HOTEL_HEAD, lines: (r) => hotelLines(r, ours) };
  if (tab === "transport") return { head: TRANSPORT_HEAD, lines: (r) => transportLines(r, ours) };
  if (tab === "flight") return { head: FLIGHT_HEAD, lines: (r) => flightLines(r, ours) };
  return { head: SERVICE_HEAD, lines: (r) => serviceLines(r, ours) };
}

// ------------------------------------------------------------------ breakdown under the table
/**
 * The rows shown, in words (owner 2026-11-29: «بريك داون … كلام مش شارتس», following the filters and dates):
 * hotels — rooms, room-nights and rooms by type; every other kind — its units (seats, tickets, visas, people)
 * and by route / country / program. A round trip's return row is the same people: counted once.
 */
export type BreakdownSection = {
  tab: RowTab;
  label: string;
  summary: string;
  parts: string[];
  /** hotels: how many rooms for how many nights («3 غرف × ليلتين») — owner 2026-11-29 */
  byNights?: string[];
};

const roomsWord = (n: number) =>
  n === 1 ? "غرفة" : n === 2 ? "غرفتين" : n <= 10 ? `${n} غرف` : `${n} غرفة`;
const nightsWord = (n: number) =>
  n === 1 ? "ليلة" : n === 2 ? "ليلتين" : n <= 10 ? `${n} ليالي` : `${n} ليلة`;

const TAB_TITLE: Record<RowTab, string> = {
  hotel: "الفنادق",
  transport: "النقل",
  flight: "الطيران",
  trip: "الرحلات",
  visa: "التأشيرات",
  pilgrim: "العمرة والحج",
  other: "خدمات تانية",
};
const TAB_UNIT: Record<RowTab, string> = {
  hotel: "غرفة",
  transport: "كرسي",
  flight: "تذكرة",
  trip: "فرد",
  visa: "تأشيرة",
  pilgrim: "فرد",
  other: "فرد",
};
const ORDER: RowTab[] = ["hotel", "transport", "flight", "trip", "visa", "pilgrim", "other"];

const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
const sorted = (m: Map<string, number>) =>
  [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"));

export function manifestBreakdown(
  items: readonly { r: ManifestRow; l: Pick<SheetLine, "count" | "type" | "units"> }[],
): BreakdownSection[] {
  const acc = new Map<
    RowTab,
    {
      units: number;
      nights: number;
      bookings: Set<string>;
      by: Map<string, number>;
      byN: Map<number, number>;
    }
  >();
  for (const { r, l } of items) {
    if (r.leg === "return") continue;
    const tab = tabOf(r);
    const a = acc.get(tab) ?? {
      units: 0,
      nights: 0,
      bookings: new Set(),
      by: new Map(),
      byN: new Map(),
    };
    acc.set(tab, a);
    a.units += l.count;
    a.bookings.add(r.reservation_id);
    if (tab === "hotel") {
      const n = Math.max(0, r.nights || 0);
      a.nights += l.count * n;
      a.byN.set(n, (a.byN.get(n) ?? 0) + l.count);
      if (l.units.length) for (const u of l.units) add(a.by, u.name || "غير محدد", 1);
      else add(a.by, l.type || "غير محدد", l.count);
    } else {
      const d = r.details ?? {};
      const key =
        tab === "transport" || tab === "flight"
          ? [s(d["from"]), s(d["to"])].filter(Boolean).join(" ← ") +
            (s(d["return_date"]) || s(d["trip"]) === "round" ? " (ذهاب وعودة)" : "")
          : tab === "visa"
            ? s(d["country"])
            : (r.title ?? "").trim();
      add(a.by, key || typeLabel(r.service_kind, r.external), l.count);
    }
  }
  return ORDER.filter((t) => acc.has(t)).map((t) => {
    const a = acc.get(t)!;
    const n = a.bookings.size;
    const head = [`${a.units} ${TAB_UNIT[t]}`, `${n} ${n === 1 ? "حجز" : "حجوزات"}`];
    // hotels (owner 2026-11-29): the number of rooms, then rooms × nights, then the room types — nothing else
    if (t === "hotel") head.splice(0, head.length, `عدد الغرف ${a.units}`);
    return {
      tab: t,
      label: TAB_TITLE[t],
      summary: head.join(" · "),
      parts: sorted(a.by).map(([k, c]) =>
        t === "hotel" ? `${c} ${k}` : `${k}: ${c} ${TAB_UNIT[t]}`,
      ),
      ...(t === "hotel"
        ? {
            byNights: [...a.byN]
              .sort((x, y) => x[0] - y[0])
              .map(([n, c]) => `${roomsWord(c)} × ${nightsWord(n)}`),
          }
        : {}),
    };
  });
}
