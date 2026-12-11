// B2B website (owner's decisions 2026-11-17): pure helpers for «إدارة الموقع» and «طلبات الموقع».
// The database decides prices and what is shown; these only shape forms and text.
import type { Offer } from "@/features/new-booking/api";
import type { HotelLine, Pax, RoomPick } from "@/features/new-booking/model";

export type Listing = {
  id: string;
  published: boolean;
  featured: boolean;
  sort_no: number;
  slug: string;
  published_at: string | null;
};

export type AdminHotel = {
  id: string;
  name: string;
  city: string | null;
  stars: number | null;
  cover_path: string | null;
  is_demo: boolean;
  listing: Listing | null;
  from: { price: number; currency: string; meal_plan: string } | null;
  missing: string[];
  /** where the B2B price comes from: the system's sell seasons or the website's own */
  price_source?: "system" | "site";
  contracted?: boolean;
};

export type AdminOffer = {
  id: string;
  kind: string;
  title: string;
  currency: string;
  valid_from: string | null;
  valid_to: string | null;
  cover: string | null;
  listing: Listing | null;
  from_price: number | null;
  missing: string[];
};

export type AdminList = {
  can_publish: boolean;
  can_price: boolean;
  hotels: AdminHotel[];
  offers: AdminOffer[];
  requests_new: number;
};

export type RateRooms = {
  rate_id: string;
  general: boolean;
  currency: string;
  meal_plan: string;
  valid_from: string;
  valid_to: string;
  can_edit: boolean;
  rooms: {
    room_type_id: string;
    name: string;
    code: string;
    sell_weekday: number | null;
    sell_weekend: number | null;
    cost_weekday: number | null;
    cost_weekend: number | null;
    b2b_weekday: number | null;
    b2b_weekend: number | null;
  }[];
};

export type RequestStatus = "new" | "assigned" | "converted" | "rejected";
export type WebRequest = {
  id: string;
  ref: string;
  status: RequestStatus;
  kind: "hotel" | "offer";
  item_title: string;
  offer_kind: string | null;
  accommodation_id: string | null;
  offer_id: string | null;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string;
  lang: "ar" | "en";
  details: {
    check_in?: string;
    check_out?: string;
    nights?: number;
    meal_plan?: string;
    currency?: string;
    rooms?: { room_type_id: string; name: string; qty: number; total: number | null }[];
    adults?: number;
    children?: number[];
    date?: string;
    option?: number;
    option_name?: string;
    persons?: number;
    double?: number;
    triple?: number;
    quad?: number;
    adult?: number;
    child?: number;
    infant?: number;
    notes?: string;
  };
  quoted: {
    total?: number | null;
    currency?: string;
    on_request?: boolean;
    children_on_request?: boolean;
  };
  party_id: string | null;
  party_name: string | null;
  assigned_to: string | null;
  assigned_name: string | null;
  assigned_at: string | null;
  reservation_id: string | null;
  reservation_ref: string | null;
  reject_reason: string | null;
  created_at: string;
  events: { event: string; note: string; at: string; by: string | null }[] | null;
};

export const STATUS_LABEL: Record<RequestStatus, string> = {
  new: "جديد",
  assigned: "مع موظف",
  converted: "اتحوّل لحجز",
  rejected: "اترفض",
};

export const EVENT_LABEL: Record<string, string> = {
  submitted: "اتبعت من الموقع",
  assigned: "اتستلم",
  note: "ملاحظة",
  converted: "اتحوّل لحجز",
  rejected: "اترفض",
  reopened: "اتفتح تاني",
};

export const OFFER_KIND_LABEL: Record<string, string> = {
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلة يوم",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرة",
  other: "خدمة",
};

/** «الموقع» department (owner 2026-11-18): its own rail section, one page per kind of thing on the site. */
export type WebSection = "hotels" | "pilgrimage" | "daytrip" | "transport" | "other";
export const WEB_SECTIONS: { key: WebSection; label: string; kinds: string[] }[] = [
  { key: "hotels", label: "الفنادق", kinds: [] },
  { key: "pilgrimage", label: "العمرة والحج", kinds: ["umrah", "hajj"] },
  { key: "daytrip", label: "رحلات اليوم", kinds: ["daytrip"] },
  { key: "transport", label: "النقل", kinds: ["transport"] },
  { key: "other", label: "طيران وتأشيرات وخدمات", kinds: ["flight", "visa", "other"] },
];
export const isWebSection = (v: unknown): v is WebSection =>
  typeof v === "string" && WEB_SECTIONS.some((x) => x.key === v);
/** The site section an offer kind belongs to (unknown kinds go to «other»). */
export function webSectionOf(kind: string): WebSection {
  return WEB_SECTIONS.find((x) => x.kinds.includes(kind))?.key ?? "other";
}

/** A typed slug the way the database keeps it (lowercase letters, digits, single dashes). */
export function cleanSlug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Egyptian mobiles 01xxxxxxxxx → 201xxxxxxxxx for wa.me; other numbers as typed (digits only). */
export function waNumber(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (/^01\d{9}$/.test(d)) return `2${d}`;
  if (d.startsWith("00")) return d.slice(2);
  return d;
}

/** One line about what was asked: «3 ليالي · 2 دبل + 1 تربل · 4 كبار + طفل (5)». */
export function requestSummary(r: Pick<WebRequest, "kind" | "details">): string {
  const d = r.details;
  const parts: string[] = [];
  if (r.kind === "hotel") {
    if (d.nights) parts.push(`${d.nights} ${d.nights > 10 || d.nights < 3 ? "ليلة" : "ليالي"}`);
    const rooms = (d.rooms ?? []).map((x) => `${x.qty} ${x.name}`).join(" + ");
    if (rooms) parts.push(rooms);
    const kids = d.children ?? [];
    const people = [
      d.adults ? `${d.adults} كبار` : "",
      kids.length ? `${kids.length} أطفال (${kids.join("، ")})` : "",
    ]
      .filter(Boolean)
      .join(" + ");
    if (people) parts.push(people);
  } else {
    if (d.option_name) parts.push(d.option_name);
    const counts: [keyof WebRequest["details"], string][] = [
      ["double", "دبل"],
      ["triple", "تربل"],
      ["quad", "كواد"],
      ["adult", "كبار"],
      ["child", "أطفال"],
      ["infant", "رضّع"],
      ["persons", "أفراد"],
    ];
    const c = counts
      .map(([k, w]) => (Number(d[k]) > 0 ? `${d[k]} ${w}` : ""))
      .filter(Boolean)
      .join(" + ");
    if (c) parts.push(c);
  }
  return parts.join(" · ");
}

/** People in a request: adults + children ages. */
export function requestPeople(r: Pick<WebRequest, "kind" | "details">): {
  adults: number;
  ages: number[];
} {
  const d = r.details;
  if (r.kind === "hotel") return { adults: Math.max(1, d.adults ?? 1), ages: d.children ?? [] };
  const adults =
    (d.adult ?? 0) + (d.double ?? 0) + (d.triple ?? 0) + (d.quad ?? 0) + (d.persons ?? 0) || 1;
  const kids = (d.child ?? 0) + (d.infant ?? 0);
  return { adults, ages: Array.from({ length: kids }, (_, i) => (i < (d.child ?? 0) ? 8 : 1)) };
}

export type RoomTypeRef = { id: string; name: string; code: string; occupancy: number };

/**
 * What «إنشاء حجز» starts with for a request: the receiver (the company's contact) and the people,
 * and for a hotel the hotel line itself (hotel, dates, meal plan, rooms). Offers are added by hand.
 */
export function requestPrefill(
  r: WebRequest,
  roomTypes: readonly RoomTypeRef[],
  mk: {
    pax: (p: Partial<Pax>) => Pax;
    hotel: (key: number, checkIn?: string, checkOut?: string) => HotelLine;
    key: () => number;
  },
): { pax: Pax[]; line: HotelLine | null; notes: string } {
  const { adults, ages } = requestPeople(r);
  const pax: Pax[] = [mk.pax({ name: r.contact_name, phone: r.phone })];
  for (let i = 1; i < adults; i++) pax.push(mk.pax({}));
  for (const a of ages) pax.push(mk.pax({ type: "child", age: String(a) }));
  const notes = [`طلب من الموقع ${r.ref} — ${r.company_name}`, r.details.notes ?? ""]
    .filter(Boolean)
    .join("\n");
  const d = r.details;
  if (r.kind !== "hotel" || !r.accommodation_id || !d.check_in || !d.check_out)
    return { pax, line: null, notes };
  const { known, siteOnly } = splitRequestRooms(d.rooms ?? [], roomTypes);
  const notes2 = siteOnly.length
    ? `${notes}\nغرف من سعر الموقع (مش في السيستم): ${siteOnly.map((x) => `${x.name} × ${x.qty}`).join("، ")}`
    : notes;
  const rooms: RoomPick[] = known.map((x) => {
    const t = roomTypes.find((rt) => rt.id === x.room_type_id);
    return {
      id: x.room_type_id,
      name: t?.name ?? x.name,
      code: t?.code ?? "",
      occupancy: t?.occupancy ?? 2,
      qty: x.qty,
    };
  });
  const line: HotelLine = {
    ...mk.hotel(mk.key(), d.check_in, d.check_out),
    hotelId: r.accommodation_id,
    meal: d.meal_plan ?? "",
    currency: d.currency ?? "EGP",
    rooms,
  };
  return { pax, line, notes: notes2 };
}

// ---------------------------------------------------------------- B2B prices of an offer

/** Price fields of an offer kind: a program (rooms), a day trip (people), or one price. */
export function offerPriceShape(kind: string): "program" | "trip" | "plain" {
  if (kind === "umrah" || kind === "hajj") return "program";
  if (kind === "daytrip") return "trip";
  return "plain";
}

export type OfferPriceForm = {
  price: string;
  child: string;
  infant: string;
  options: { name: string; group: boolean; values: Record<string, string> }[];
};

const s = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

/** The B2B form of an offer. With no B2B price saved yet it starts from the selling prices
    (owner 2026-11-18: «يتملى لوحده من سعر البيع») — nothing is saved until «احفظ». */
export function offerPriceForm(o: Offer, prices: Record<string, unknown> | null): OfferPriceForm {
  const shape = offerPriceShape(o.kind);
  const p = (prices && Object.keys(prices).length ? prices : offerSellPrices(o)) as {
    price?: number;
    child?: number;
    infant?: number;
    options?: Record<string, number>[];
  };
  const opts =
    shape === "program"
      ? (o.program?.options ?? []).map((x) => ({ name: x.name, group: false }))
      : shape === "trip"
        ? (o.trip?.options ?? []).map((x) => ({ name: x.name, group: x.per === "booking" }))
        : [];
  return {
    price: s(p.price),
    child: s(p.child),
    infant: s(p.infant),
    options: opts.map((x, i) => {
      const v = p.options?.[i] ?? {};
      return { ...x, values: Object.fromEntries(Object.entries(v).map(([k, n]) => [k, s(n)])) };
    }),
  };
}

/** The offer's own selling prices in the B2B shape (the starting point of a new B2B price). */
export function offerSellPrices(o: Offer): Record<string, unknown> {
  const shape = offerPriceShape(o.kind);
  const clean = (r: Record<string, number | null | undefined>) =>
    Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === "number"));
  if (shape === "program")
    return {
      options: (o.program?.options ?? []).map((x) => clean({ ...(x.prices ?? {}) })),
      ...(o.program?.child_price != null ? { child: o.program.child_price } : {}),
      ...(o.program?.infant_price != null ? { infant: o.program.infant_price } : {}),
    };
  if (shape === "trip")
    return {
      options: (o.trip?.options ?? []).map((x) =>
        clean(
          x.per === "booking"
            ? { group: x.prices?.group }
            : { adult: x.prices?.adult, child: x.prices?.child, infant: x.prices?.infant },
        ),
      ),
    };
  return o.sell != null ? { price: o.sell } : {};
}

export const PROGRAM_KEYS = [
  ["double", "دبل"],
  ["triple", "تربل"],
  ["quad", "كواد"],
] as const;
export const TRIP_KEYS = [
  ["adult", "الفرد"],
  ["child", "الطفل"],
  ["infant", "الرضيع"],
] as const;

export function offerPricePayload(kind: string, f: OfferPriceForm): Record<string, unknown> {
  const n = (v: string | undefined) => (v === undefined || v.trim() === "" ? undefined : Number(v));
  const shape = offerPriceShape(kind);
  if (shape === "plain") return f.price.trim() ? { price: Number(f.price) } : {};
  const options = f.options.map((o) => {
    const ks: string[] = o.group
      ? ["group"]
      : shape === "program"
        ? PROGRAM_KEYS.map(([k]) => k)
        : TRIP_KEYS.map(([k]) => k);
    return Object.fromEntries(
      ks.map((k) => [k, n(o.values[k])]).filter(([, v]) => v !== undefined),
    );
  });
  const out: Record<string, unknown> = { options };
  if (shape === "program") {
    if (n(f.child) !== undefined) out["child"] = n(f.child);
    if (n(f.infant) !== undefined) out["infant"] = n(f.infant);
  }
  return out;
}

// ---------------------------------------------------------------- standalone website pricing (per hotel)
export type SiteRoom = {
  id: string;
  name: string;
  occupancy: number;
  max_children: number;
  description: string;
  photos: string[];
  sort_no: number;
  active: boolean;
};
export type SiteSeasonRoom = {
  room_id: string;
  weekday: number | null;
  weekend: number | null;
  cost: number | null;
};
export type SiteSeason = {
  id: string;
  label: string;
  valid_from: string;
  valid_to: string;
  meal_plan: string;
  currency: string;
  active: boolean;
  rooms: SiteSeasonRoom[];
};
export type SiteData = {
  mode: "system" | "site";
  can_price: boolean;
  rooms: SiteRoom[];
  seasons: SiteSeason[];
};

/** Only the booking-request rooms that are real system room types can be carried into a booking line; a site-only room
 *  (standalone pricing) goes into the notes as text so nothing invalid reaches the reservation. */
export function splitRequestRooms<T extends { room_type_id: string; name: string; qty: number }>(
  rooms: readonly T[],
  roomTypes: readonly { id: string }[],
): { known: T[]; siteOnly: T[] } {
  const known: T[] = [];
  const siteOnly: T[] = [];
  for (const r of rooms)
    (roomTypes.some((t) => t.id === r.room_type_id) ? known : siteOnly).push(r);
  return { known, siteOnly };
}
