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
  currency: string;
  due: number;
  paid: number;
  outstanding: number;
  at_hotel: number;
  at_hotel_recorded: boolean;
  on_arrival: number;
  arrival_account: string | null;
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
export const canNoShow = (r: ManifestRow, today: string) =>
  (r.stage === "confirmed" || r.stage === "hotel_confirmation") &&
  r.start <= today &&
  !r.no_show_at;

// ------------------------------------------------------------------ guests and details
export type GuestLine = { room: string; names: string; phone: string; kids: string; note: string };

const clean = (xs: readonly (string | null | undefined)[] | null | undefined) =>
  (xs ?? []).map((x) => (x ?? "").trim());

/** One line per room (hotel) or one line with every traveller (service). */
export function guestLines(r: ManifestRow): GuestLine[] {
  if (r.kind === "hotel" && Array.isArray(r.rooms)) {
    return r.rooms.flatMap((rm) => {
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
  r.kind === "hotel" && Array.isArray(r.rooms)
    ? r.rooms.reduce((a, x) => a + x.qty, 0)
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
      go && `التجمع: ${go}`,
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
};
export const emptyFilters = (): ManifestFilters => ({
  q: "",
  provider: "",
  type: "",
  mode: "arrival",
  status: "",
});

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

// ------------------------------------------------------------------ the short sheet for the hotel
export const HOTEL_HEAD = [
  "الوصول",
  "المغادرة",
  "نوع الغرفة",
  "عدد الغرف",
  "اسم المستلم",
  "يدفع عندكم",
] as const;

const uniq = (xs: readonly string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** What the hotel needs and nothing else: dates, room type, how many, who receives, what is paid there. */
export function hotelLines(r: ManifestRow): string[][] {
  const pay =
    r.at_hotel > 0 && !r.at_hotel_recorded
      ? `${r.at_hotel.toLocaleString("en-US")} ${r.currency}`
      : "";
  const make = (room: string, qty: number, names: string[], first: boolean) => [
    r.start,
    r.end,
    room,
    String(qty),
    (names.length ? names : [r.customer]).join("، "),
    first ? pay : "",
  ];
  if (r.kind === "hotel" && Array.isArray(r.rooms) && r.rooms.length) {
    const all = uniq(r.rooms.flatMap((rm) => clean(rm.guest_names)));
    return r.rooms.map((rm, i) => {
      const own = uniq(clean(rm.guest_names));
      return make(rm.name, rm.qty, own.length ? own : all.slice(0, 1), i === 0);
    });
  }
  const g = guestLines(r)[0];
  return [
    make(
      g?.room || typeLabel(r.service_kind, r.external),
      guestCount(r) || 1,
      uniq(clean(r.names)),
      true,
    ),
  ];
}

// ------------------------------------------------------------------ the full sheet for us
export const INTERNAL_HEAD = [
  "الفندق / المورد",
  "رقم الحجز",
  "رقم التأكيد",
  "الحالة",
  "العميل",
  "تليفون العميل",
  "الوصول",
  "المغادرة",
  "الليالي",
  "الوجبات",
  "نوع الغرفة",
  "عدد الغرف",
  "أسماء النزلاء",
  "أطفال",
  "ملاحظات",
  "العملة",
  "إجمالي الحجز",
  "المدفوع",
  "المتبقي",
  "يدفع في الفندق",
  "كاش عند الوصول",
  "الخزنة",
  "اتعمل بواسطة",
] as const;

/** Cash still to be collected on arrival, into the arrival box. */
export const cashOnArrival = (r: ManifestRow) =>
  r.on_arrival > 0 && r.outstanding > 0 ? Math.min(r.on_arrival, r.outstanding) : 0;

export function internalLines(r: ManifestRow, today: string): (string | number)[][] {
  const lines = guestLines(r);
  const rooms: Record<string, { qty: number; names: string[]; kids: string[] }> = {};
  for (const g of lines) {
    const k = g.room || typeLabel(r.service_kind, r.external);
    const e = (rooms[k] ??= { qty: 0, names: [], kids: [] });
    e.qty += 1;
    if (g.names) e.names.push(g.names);
    if (g.kids) e.kids.push(g.kids);
  }
  const entries = Object.entries(rooms);
  const cash = cashOnArrival(r);
  return entries.map(([room, e], i) => [
    r.provider ?? "—",
    r.ref,
    r.confirmation_no,
    STATUS_LABEL[statusOf(r, today)],
    r.customer,
    r.customer_phone ?? "",
    r.start,
    r.end,
    r.nights,
    r.meal_plan ? mealText(r.meal_plan) : "",
    room,
    r.kind === "hotel" ? e.qty : guestCount(r) || e.qty,
    e.names.join("، "),
    e.kids.join("، "),
    i === 0 ? [r.notes, ...lines.map((g) => g.note)].filter(Boolean).join(" · ") : "",
    r.currency,
    i === 0 ? r.due : "",
    i === 0 ? r.paid : "",
    i === 0 ? r.outstanding : "",
    i === 0 && r.at_hotel > 0 ? r.at_hotel : "",
    i === 0 && cash > 0 ? cash : "",
    i === 0 && cash > 0 ? (r.arrival_account ?? "الخزنة") : "",
    i === 0 ? (r.created_by_name ?? "") : "",
  ]);
}
