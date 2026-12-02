// «حجز جديد» and the offers catalog: thin wrappers over public.unified_booking_create,
// public.customer_by_phone, public.service_offers_list and public.service_offer_save.
import { toast } from "sonner";
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import { readProgram, type Program, type ProgramCost, type ProgramWeb } from "./program";
import { readTrip, readTripCost, type Trip, type TripCost } from "./trip";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nullable = <T>(v: T | null): T => v as T;

export type OfferKind = "flight" | "hajj" | "umrah" | "visa" | "transport" | "daytrip" | "other";
export type Offer = {
  id: string;
  kind: OfferKind;
  title: string;
  supplier_id: string;
  supplier_name: string;
  currency: string;
  pricing: "person" | "booking";
  sell: number;
  min_sell: number | null;
  /** only for people who may see costs */
  cost: number | null;
  valid_from: string | null;
  valid_to: string | null;
  details: Record<string, string>;
  notes: string;
  is_active: boolean;
  supplier_phone: string;
  /** umrah/hajj program (flyer shape); null for plain offers */
  program: Program | null;
  /** program costs, only for people who may see costs */
  program_cost: ProgramCost | null;
  /** day trip program; null for other kinds */
  trip: Trip | null;
  /** day trip costs, only for people who may see costs */
  trip_cost: TripCost | null;
  /** website data (description, photos, …) for kinds other than umrah / hajj */
  web: ProgramWeb;
};

export const OFFER_KINDS: Record<OfferKind, string> = {
  flight: "طيران",
  visa: "تأشيرات",
  hajj: "حج",
  umrah: "عمرة",
  transport: "نقل",
  daytrip: "رحلات اليوم",
  other: "أخرى",
};
export const OFFER_KIND_ORDER: OfferKind[] = [
  "flight",
  "visa",
  "hajj",
  "umrah",
  "transport",
  "daytrip",
  "other",
];

/** Fields shown for each kind (kept in `details`). */
export const OFFER_FIELDS: Record<OfferKind, { key: string; label: string; ltr?: boolean }[]> = {
  flight: [
    { key: "from", label: "من" },
    { key: "to", label: "إلى" },
    { key: "airline", label: "شركة الطيران" },
    { key: "class", label: "الدرجة" },
    { key: "baggage", label: "الشنط" },
  ],
  visa: [
    { key: "country", label: "الدولة" },
    { key: "visa_type", label: "نوع التأشيرة" },
    { key: "duration", label: "مدة الإقامة" },
    { key: "processing", label: "مدة الاستخراج" },
  ],
  hajj: [
    { key: "program", label: "البرنامج" },
    { key: "nights", label: "عدد الليالي", ltr: true },
    { key: "makkah_hotel", label: "فندق مكة" },
    { key: "madinah_hotel", label: "فندق المدينة" },
  ],
  umrah: [
    { key: "program", label: "البرنامج" },
    { key: "nights", label: "عدد الليالي", ltr: true },
    { key: "makkah_hotel", label: "فندق مكة" },
    { key: "madinah_hotel", label: "فندق المدينة" },
  ],
  transport: [
    { key: "from", label: "من" },
    { key: "to", label: "إلى" },
    { key: "vehicle", label: "نوع العربية" },
    { key: "seats", label: "عدد الكراسي", ltr: true },
  ],
  daytrip: [
    { key: "destination", label: "المكان" },
    { key: "start_time", label: "المعاد", ltr: true },
  ],
  other: [{ key: "description", label: "الوصف" }],
};

export const nbKeys = {
  offers: (kind: string, on: string, all: boolean, q: string) =>
    ["nb", "offers", kind, on, all, q] as const,
  phone: (p: string) => ["nb", "phone", p] as const,
};

const toOffer = (o: Record<string, unknown>): Offer => ({
  id: String(o["id"]),
  kind: o["kind"] as OfferKind,
  title: String(o["title"] ?? ""),
  supplier_id: String(o["supplier_id"]),
  supplier_name: String(o["supplier_name"] ?? ""),
  currency: String(o["currency"] ?? "EGP").trim(),
  pricing: o["pricing"] === "booking" ? "booking" : "person",
  sell: Number(o["sell"]),
  min_sell: o["min_sell"] === null || o["min_sell"] === undefined ? null : Number(o["min_sell"]),
  cost: o["cost"] === null || o["cost"] === undefined ? null : Number(o["cost"]),
  valid_from: (o["valid_from"] as string | null) ?? null,
  valid_to: (o["valid_to"] as string | null) ?? null,
  details: (o["details"] as Record<string, string>) ?? {},
  notes: String(o["notes"] ?? ""),
  is_active: o["is_active"] !== false,
  supplier_phone: String(o["supplier_phone"] ?? ""),
  program: o["kind"] === "daytrip" ? null : readProgram(o["program"]),
  program_cost:
    o["kind"] !== "daytrip" && o["program_cost"] && typeof o["program_cost"] === "object"
      ? (o["program_cost"] as ProgramCost)
      : null,
  trip: o["kind"] === "daytrip" ? readTrip(o["program"]) : null,
  trip_cost: o["kind"] === "daytrip" ? readTripCost(o["program_cost"]) : null,
  web:
    o["web"] && typeof o["web"] === "object" && !Array.isArray(o["web"])
      ? (o["web"] as ProgramWeb)
      : {},
});

/** Seats of a day trip on a day: {capacity, taken, left} (capacity null = open). */
export function daytripSeatsQuery(offer: string, date: string) {
  return queryOptions({
    queryKey: ["nb", "trip-seats", offer, date] as const,
    queryFn: async () => {
      const r = await supabase.rpc("daytrip_seats", { _offer: offer, _date: date });
      if (r.error) fail(r.error, "تعذر تحميل الأماكن.");
      const d = (r.data ?? {}) as Record<string, unknown>;
      const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      return { capacity: num(d["capacity"]), taken: Number(d["taken"] ?? 0), left: num(d["left"]) };
    },
    staleTime: 15_000,
  });
}

export function offersQuery(f: { kind: OfferKind | ""; on: string; all?: boolean; q?: string }) {
  return queryOptions({
    queryKey: nbKeys.offers(f.kind, f.on, Boolean(f.all), f.q ?? ""),
    queryFn: async () => {
      const r = await supabase.rpc("service_offers_list", {
        _kind: nullable<string>(f.kind || null),
        _q: f.q ?? "",
        _on: nullable<string>(f.on || null),
        _all: Boolean(f.all),
      });
      if (r.error) fail(r.error, "تعذر تحميل العروض.");
      return ((r.data ?? []) as Record<string, unknown>[]).map(toOffer);
    },
    staleTime: 30_000,
  });
}

export const offerCanEditQuery = queryOptions({
  queryKey: ["nb", "offer-can-edit"] as const,
  queryFn: async () => {
    const r = await supabase.rpc("service_offer_can_edit");
    if (r.error) return false;
    return Boolean(r.data);
  },
  staleTime: 300_000,
});

export type OfferInput = {
  id: string | null;
  kind: OfferKind;
  title: string;
  supplier_id: string;
  currency: string;
  pricing: "person" | "booking";
  sell: number;
  min_sell: number | null;
  cost: number;
  valid_from: string | null;
  valid_to: string | null;
  details: Record<string, string>;
  notes: string;
  is_active: boolean;
  /** umrah/hajj program, or a day trip (`Trip`) for kind daytrip */
  program?: Program | Trip;
  program_cost?: ProgramCost | TripCost;
  /** website data for kinds other than umrah / hajj (umrah / hajj keep it in `program.web`) */
  web?: ProgramWeb;
};

export async function saveOffer(o: OfferInput): Promise<string> {
  const r = await supabase.rpc("service_offer_save", { _offer: o as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ العرض.");
  return r.data as unknown as string;
}

export type PhoneMatch = {
  id: string;
  name: string;
  code: string;
  phone: string;
  is_individual: boolean;
};

export async function customersByPhone(phone: string): Promise<PhoneMatch[]> {
  const r = await supabase.rpc("customer_by_phone", { _phone: phone });
  if (r.error) fail(r.error, "تعذر البحث بالتليفون.");
  return (r.data ?? []) as unknown as PhoneMatch[];
}

export type UnifiedResult = {
  group_id: string;
  customer_id: string;
  replayed?: boolean;
  /** services held for the GM's approval of the price (sold under the minimum / cost) */
  held?: string[];
  bookings: {
    id: string;
    ref: string;
    type: "hotel" | "service" | "external_hotel";
    kind?: string;
    auto_sent: boolean;
  }[];
};

/** Ask the GM for the discount / agreed price of a hotel just booked at the full price (held until he decides). */
export async function hotelPriceRequest(
  reservationId: string,
  d: { addons: unknown; sold: number | null; units: Record<string, number> | null },
  reason: string,
) {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: Parameters<typeof fail>[0] | null }>;
  const r = await rpc("hotel_booking_price_request", {
    _reservation: reservationId,
    _addons: d.addons,
    _sell_total: d.sold,
    _units: d.units,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر إرسال السعر للمدير العام.");
  return r.data as { held?: boolean };
}

export async function createUnified(payload: Json): Promise<UnifiedResult> {
  const r = await supabase.rpc("unified_booking_create", { _payload: payload });
  if (r.error) fail(r.error, "تعذر إنشاء الحجز.");
  return r.data as unknown as UnifiedResult;
}

/** «سجّل دفعة» on the booking page: spread over the booking's live services (earliest first). */
export async function groupPay(key: string, reservation: string, payment: Json) {
  const r = await supabase.rpc("booking_group_pay", {
    _key: key,
    _reservation: reservation,
    _payment: payment,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الدفعة.");
  return r.data;
}

/** Registered hotels («مباشر») and intermediary companies («وسيط») for an outside hotel line. */
export type BookingSources = {
  hotels: {
    id: string;
    name: string;
    city: string;
    address: string;
    contracted: boolean;
    /** how we buy it; an intermediary comes with the company's name, contact and phone */
    channel?: "direct" | "intermediary";
    agent?: { id: string; name: string; contact: string; phone: string } | null;
  }[];
  companies: { id: string; name: string; phone: string }[];
};
export const bookingSourcesQuery = queryOptions({
  queryKey: ["new-booking", "sources"],
  queryFn: async (): Promise<BookingSources> => {
    const r = await supabase.rpc("hotel_booking_sources");
    if (r.error) fail(r.error, "تعذر تحميل الفنادق والشركات.");
    const d = (r.data ?? {}) as unknown as Partial<BookingSources>;
    return { hotels: d.hotels ?? [], companies: d.companies ?? [] };
  },
  staleTime: 60_000,
});

/**
 * «فندق جديد» (owner 2026-11-25): a hotel we never dealt with, registered from «إنشاء حجز» with its basic data — the
 * hotel and at once its own supplier account (what the booking, statements and books use). A name already
 * registered gives that hotel back.
 */
export type QuickHotel = {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string;
  supplier_id: string;
  existing: boolean;
};
export async function quickAddHotel(args: {
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  stars: number | null;
  contactName?: string;
}) {
  type Rpc = (
    fn: string,
    a: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: DbErr }>;
  const rpc = (supabase.rpc as unknown as Rpc).bind(supabase);
  const r = await rpc("hotel_quick_add", {
    _name: args.name.trim(),
    _city: args.city.trim(),
    _address: args.address.trim(),
    _phone: args.phone.trim(),
    _email: args.email.trim(),
    _stars: args.stars,
    _contact_name: (args.contactName ?? "").trim(),
  });
  if (r.error) fail(r.error, "تعذر تسجيل الفندق.");
  return r.data as QuickHotel;
}

/**
 * Outside hotels bought direct that were only typed by name (owner 2026-11-27: «مش لازم يكون فندق متسجل … يكتب اسمه
 * والسيستم يسجله كمورد على طول … تليفون تواصل واسم … ويكمّل بياناته بعدين»): registered right before the booking
 * (hotel + its supplier account + the contact), once per name; every line / period of that name gets its id.
 * A name already registered gives that hotel back, so a retry never makes a second one.
 */
export async function registerNewHotels<L extends { type: string }>(
  lines: readonly L[],
): Promise<L[]> {
  type Ext = L & {
    type: "external_hotel";
    channel: string;
    hotelId: string;
    hotelName: string;
    city: string;
    address: string;
    contactName?: string;
    contactPhone?: string;
  };
  const isNew = (l: L): l is Ext => {
    const x = l as unknown as Partial<Ext>;
    return (
      l.type === "external_hotel" && x.channel === "direct" && !x.hotelId && !!x.hotelName?.trim()
    );
  };
  const made = new Map<string, QuickHotel>();
  for (const l of lines) {
    if (!isNew(l)) continue;
    const k = l.hotelName.trim().toLowerCase();
    if (made.has(k)) continue;
    made.set(
      k,
      await quickAddHotel({
        name: l.hotelName,
        city: l.city,
        address: l.address,
        phone: l.contactPhone ?? "",
        email: "",
        stars: null,
        contactName: l.contactName ?? "",
      }),
    );
  }
  if (made.size === 0) return [...lines];
  return lines.map((l) => {
    if (!isNew(l)) return l;
    const h = made.get(l.hotelName.trim().toLowerCase())!;
    return {
      ...l,
      hotelId: h.id,
      hotelName: h.name,
      city: l.city || h.city,
      address: l.address || h.address,
    };
  });
}

/**
 * Transport companies typed by name in «إنشاء حجز» that aren't registered (owner 2026-12-02: «لو مش موجود أضيفه كجديد
 * ويضاف كمورد زي ما بعمل في الفنادق الخارجية»): registered right before the booking (`transport_quick_add`: supplier,
 * a transport service with no route, the contact), once per name; a name already registered gives it back.
 */
export async function registerNewTransport<L extends { type: string }>(
  lines: readonly L[],
): Promise<L[]> {
  type Svc = L & {
    type: "service";
    kind: string;
    supplierId: string;
    newCompany?: { name: string; phone: string; contact: string } | undefined;
  };
  const isNew = (l: L): l is Svc => {
    const x = l as unknown as Partial<Svc>;
    return (
      l.type === "service" && x.kind === "transport" && !x.supplierId && !!x.newCompany?.name.trim()
    );
  };
  const made = new Map<string, string>();
  for (const l of lines) {
    if (!isNew(l)) continue;
    const c = l.newCompany!;
    const k = c.name.trim().toLowerCase();
    if (made.has(k)) continue;
    type Rpc = (
      fn: string,
      a: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: DbErr }>;
    const call = (supabase.rpc as unknown as Rpc).bind(supabase);
    const r = await call("transport_quick_add", {
      _name: c.name.trim(),
      _phone: c.phone.trim(),
      _contact_name: c.contact.trim(),
    });
    if (r.error) fail(r.error, "تعذر تسجيل شركة النقل.");
    made.set(k, (r.data as unknown as { id: string }).id);
  }
  if (made.size === 0) return [...lines];
  return lines.map((l) =>
    isNew(l)
      ? {
          ...l,
          supplierId: made.get(l.newCompany!.name.trim().toLowerCase())!,
          newCompany: undefined,
        }
      : l,
  );
}

/** «وسيط فنادق»: a company we buy hotel rooms through (contracting only). */
export async function saveHotelAgent(args: {
  name: string;
  phone: string;
  email?: string;
  notes?: string;
}) {
  const r = await supabase.rpc("hotel_agent_save", {
    _name: args.name,
    _phone: args.phone,
    _email: args.email ?? "",
    _notes: args.notes ?? "",
  });
  if (r.error) fail(r.error, "تعذر حفظ الشركة.");
  return r.data as unknown as string;
}

// ------------------------------------------------------------------ customer: company or individual
/** «شركة» / «هيئة» / «فرد» (owner 2026-11-19; `parties.org_kind`, null = company) */
export type CustomerKind = "company" | "authority" | "individual";
/** A company's type under «شركة» (owner 2026-11-28, decision P4; `parties.company_type`). */
export type CompanyType = "travel_agency" | "staff_travel";
export const COMPANY_TYPE_LABEL: Record<CompanyType, string> = {
  travel_agency: "شركة سياحة",
  staff_travel: "شركة لموظفيها",
};
export const COMPANY_TYPE_HINT: Record<CompanyType, string> = {
  travel_agency: "بتشتري مننا وتبيع لعملائها (B2B)",
  staff_travel: "شركة أو بنك أو نادي بيسفّر موظفيه أو أعضاءه",
};
/** Business segment used by the strategy work (`ops_private.customer_segment`). */
export type CustomerSegment = "individual" | "authority" | CompanyType | "unclassified";
export type FoundCustomer = {
  id: string;
  name: string;
  code: string;
  phone: string;
  is_individual: boolean;
  kind?: CustomerKind;
  company_type?: CompanyType | null;
  segment?: CustomerSegment;
  existed?: boolean;
};
/** What goes to the server as the kind: a company is sent as its type (a new company needs one). */
export const kindForServer = (kind: CustomerKind, companyType?: CompanyType | null): string =>
  kind === "company" && companyType ? companyType : kind;

/** Customers of one kind by name, code or phone digits (booking team). */
export async function findCustomers(kind: CustomerKind, q: string): Promise<FoundCustomer[]> {
  const r = await supabase.rpc("booking_customer_find", { _kind: kind, _q: q });
  if (r.error) fail(r.error, "تعذر البحث عن العميل.");
  return (r.data ?? []) as unknown as FoundCustomer[];
}

/** «تعديل بيانات العميل» (owner 2026-12-01): saves the creation form's fields over the saved ones in one call
 *  (`public.customer_update`; the kind changes only for the GM, a person stays a person; `adv` = «إعدادات متقدمة»). */
export async function updateCustomer(
  party: string,
  kind: CustomerKind,
  companyType: CompanyType | null,
  name: string,
  phone: string,
  extra: Record<string, string>,
  adv: Record<string, string>,
): Promise<void> {
  const r = await supabase.rpc(
    "customer_update" as never,
    {
      _party: party,
      _kind: kindForServer(kind, companyType),
      _name: name,
      _phone: phone,
      _extra: extra,
      _adv: adv,
    } as never,
  );
  if (r.error) fail(r.error, "تعذر حفظ بيانات العميل.");
}

/** Registers a customer with its kind and the rest of its data (`public.customer_create`; an existing one
 * only gets its empty fields filled). */
export async function createCustomer(
  kind: CustomerKind,
  name: string,
  phone: string,
  extra: Record<string, string>,
  companyType?: CompanyType | null,
): Promise<FoundCustomer> {
  const r = await supabase.rpc("customer_create", {
    _kind: kindForServer(kind, companyType),
    _name: name,
    _phone: phone,
    _extra: extra,
  });
  if (r.error) fail(r.error, "تعذر تسجيل العميل.");
  const c = r.data as unknown as FoundCustomer;
  // «المدير العام · مسؤول الحجوزات · المحاسب» (owner 2026-11-30): saved on the new customer right after
  const people = kind === "individual" ? null : keysFromExtra(extra);
  if (people) {
    const k = await supabase.rpc(
      "party_key_contacts_save" as never,
      {
        _party: c.id,
        _contacts: people,
        _hotel: null,
      } as never,
    );
    if (k.error)
      toast.warning("العميل اتسجل، بس أرقام المسؤولين ماتحفظتش", {
        description: `${k.error.message} — كمّلها من صفحة العميل.`,
      });
  }
  return c;
}

/** the three people typed in a new customer's extra data (none typed = null) */
function keysFromExtra(
  x: Record<string, string>,
): Record<string, { name: string; phone: string }> | null {
  const out: Record<string, { name: string; phone: string }> = {};
  for (const [role, n, p] of [
    ["gm", "gm_name", "gm_phone"],
    ["reservations_head", "rh_name", "rh_phone"],
    ["accountant", "acc_name", "acc_phone"],
  ] as const) {
    const name = (x[n] ?? "").trim();
    const phone = (x[p] ?? "").trim();
    if (name || phone) out[role] = { name, phone };
  }
  return Object.keys(out).length ? out : null;
}

/** Registers a company / organisation or an individual with a name and a phone, right away. */
export async function addCustomer(
  kind: CustomerKind,
  name: string,
  phone: string,
  companyType?: CompanyType | null,
): Promise<FoundCustomer> {
  const r = await supabase.rpc("booking_customer_add", {
    _kind: kindForServer(kind, companyType),
    _name: name,
    _phone: phone,
  });
  if (r.error) fail(r.error, "تعذر تسجيل العميل.");
  return r.data as unknown as FoundCustomer;
}

// ------------------------------------------------------------------ editing a booked hotel
/** Price of a changed stay: nights already booked keep their agreed price, new ones today's. */
export type AmendQuote = {
  check_in: string;
  check_out: string;
  nights: number;
  meal_plan: string;
  currency: string;
  rooms: Record<
    string,
    {
      room_type_id: string;
      name: string;
      qty?: number;
      complete: boolean;
      total: number | null;
      min_total: number | null;
      kept_nights: number;
      nights: { date: string; price: number | null; kept: boolean }[];
    }
  >;
};
export type AmendResult = {
  changed: boolean;
  due: number;
  stage: string;
  back_to_customer?: number;
  currency?: string;
  refund_request?: string | null;
  refund_amount?: number | null;
  /** what went back but stayed against his debt instead of a refund (owner 2026-11-28) */
  refund_netted?: number | null;
  /** under the minimum / cost: nothing changed, the change waits for the GM (owner 2026-11-25) */
  held?: boolean;
  approval?: string;
  issues?: string;
};
const rpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: DbErr }>;

/** The customer's saved payout accounts — where an amendment refund can be sent. */
export type RefundAccount = {
  id: string;
  kind: string;
  holder: string;
  bank: string;
  number: string;
  currency: string;
  is_default: boolean;
};
export const refundAccountsQuery = (party: string) =>
  queryOptions({
    queryKey: ["hb", "refund-accounts", party],
    queryFn: async (): Promise<RefundAccount[]> => {
      const r = await rpc("refund_accounts", { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل حسابات العميل.");
      return (r.data ?? []) as RefundAccount[];
    },
  });

export async function amendQuote(
  reservation: string,
  p: Record<string, unknown>,
): Promise<AmendQuote> {
  const r = await rpc("hotel_booking_amend_quote", { _reservation: reservation, _p: p });
  if (r.error) fail(r.error, "تعذر حساب السعر.");
  return r.data as AmendQuote;
}
export async function amendHotel(reservation: string, p: Record<string, unknown>, reason: string) {
  const r = await rpc("hotel_booking_amend", { _reservation: reservation, _p: p, _reason: reason });
  if (r.error) fail(r.error, "تعذر حفظ التعديل.");
  return r.data as AmendResult;
}
export async function amendExternalHotel(
  reservation: string,
  line: Record<string, unknown>,
  reason: string,
) {
  const r = await rpc("hotel_booking_amend_external", {
    _reservation: reservation,
    _line: line,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر حفظ التعديل.");
  return r.data as AmendResult;
}
/** Another hotel: the old one is cancelled with no fees and the new one booked in the same booking. */
export async function switchHotel(reservation: string, reason: string, payload: Json) {
  const r = await rpc("hotel_booking_switch", {
    _reservation: reservation,
    _reason: reason,
    _payload: payload,
  });
  if (r.error) fail(r.error, "تعذر تغيير الفندق.");
  return r.data as UnifiedResult & { moved: number; currency: string };
}
