// Phase 3 data access. Reads use RLS (cost tables return nothing without supplier_costs.view);
// every write goes through a database function that re-checks permissions and prices.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage, PAGE_SIZE } from "@/features/master-data/model";
import { addDays, isoWeekday } from "./model";

type Tables = Database["public"]["Tables"];
export type StayRate = Tables["stay_rates"]["Row"];
export type TransferRate = Tables["transfer_rates"]["Row"];
export type PricingRequest = Tables["pricing_requests"]["Row"];
export type PricingOption = Tables["pricing_request_options"]["Row"];
export type StayRateRoom = Tables["stay_rate_rooms"]["Row"];
export type StayRateDate = Tables["stay_rate_dates"]["Row"];
export type Reservation = Tables["reservations"]["Row"];
export type Stay = Tables["reservation_stays"]["Row"];
export type StayRoom = Tables["reservation_stay_rooms"]["Row"];
export type StayCost = Tables["reservation_stay_costs"]["Row"];
export type Transfer = Tables["reservation_transfers"]["Row"];
export type TransferCost = Tables["reservation_transfer_costs"]["Row"];
export type Extra = Tables["reservation_extras"]["Row"];
export type ExtraCost = Tables["reservation_extra_costs"]["Row"];
export type Guest = Tables["reservation_guests"]["Row"];
export type ReservationEvent = Tables["reservation_events"]["Row"];
export type LineTotal = Database["public"]["Views"]["reservation_line_totals"]["Row"];
export type ReservationSearchRow =
  Database["public"]["Functions"]["search_reservations"]["Returns"][number];
export type LineKind = "stay" | "transfer" | "extra";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback?: string): never {
  throw new Error(dbErrorMessage(error, fallback));
}
/** Generated RPC types mark nullable SQL arguments as required strings; null is valid for these. */
const nullable = <T>(v: T | null): T => v as T;

export const opsKeys = {
  rates: (hotel: string) => ["ops", "rates", hotel] as const,
  rateDates: (rate: string) => ["ops", "rate-dates", rate] as const,
  calendar: (hotel: string) => ["ops", "calendar", hotel] as const,
  hotelSearch: ["ops", "hotel-search"] as const,
  transferRates: ["ops", "transfer-rates"] as const,
  requests: (status: string) => ["ops", "requests", status] as const,
  request: (id: string) => ["ops", "request", id] as const,
  reservations: ["ops", "reservations"] as const,
  reservation: (id: string) => ["ops", "reservation", id] as const,
  suppliers: (types: string) => ["ops", "suppliers", types] as const,
};

// ------------------------------------------------------------------ suppliers / customers
export function suppliersQuery(types: string[]) {
  return queryOptions({
    queryKey: opsKeys.suppliers(types.join(",")),
    queryFn: async () => {
      const r = await supabase
        .from("parties")
        .select("id,code,name,supplier_types")
        .eq("is_supplier", true)
        .eq("status", "active")
        .overlaps("supplier_types", types)
        .order("name")
        .limit(1000);
      if (r.error) fail(r.error, "تعذر تحميل الموردين.");
      return r.data;
    },
  });
}

export async function searchCustomers(q: string) {
  const r = await supabase.rpc("search_parties", {
    _q: q,
    _kind: "customer",
    _status: "active",
    _limit: 10,
    _offset: 0,
  });
  if (r.error) fail(r.error, "تعذر البحث عن العملاء.");
  return r.data ?? [];
}

// ------------------------------------------------------------------ rates (seasons)
export type SeasonRow = StayRate & {
  supplier: { code: string; name: string } | null;
  customer: { code: string; name: string } | null;
  category: { name: string } | null;
  rooms: StayRateRoom[];
  dates: { count: number }[];
};

export function stayRatesQuery(accommodationId: string) {
  return queryOptions({
    queryKey: opsKeys.rates(accommodationId),
    queryFn: async () => {
      const r = await supabase
        .from("stay_rates")
        .select(
          "*, supplier:parties!stay_rates_supplier_party_id_fkey(code,name), customer:parties!stay_rates_customer_party_id_fkey(code,name), category:party_categories(name), rooms:stay_rate_rooms(*), dates:stay_rate_dates(count)",
        )
        .eq("accommodation_id", accommodationId)
        .order("valid_from", { ascending: false })
        .limit(500);
      if (r.error) fail(r.error, "تعذر تحميل الأسعار.");
      return r.data as unknown as SeasonRow[];
    },
  });
}

export type StayRateInput = {
  kind: "cost" | "sell";
  accommodation_id: string;
  supplier_party_id: string | null;
  customer_party_id: string | null;
  category_id: string | null;
  currency: string;
  valid_from: string;
  valid_to: string;
  meal_plan: string;
  child_price: number | null;
  child_weekend_price: number | null;
  status: string;
  notes: string;
  /** children's prices by age and child order (see features/operations/child-bands.ts) */
  child_bands?: Json;
  /** sell seasons only */
  child_min_price?: number | null;
  child_min_weekend_price?: number | null;
  cost_rate_id?: string | null;
};

export type RoomPriceInput = {
  room_type_id: string;
  weekday: number;
  weekend: number | null;
  /** sell seasons only: lowest price sales may use without GM approval (null = the sell price) */
  minWeekday?: number | null;
  minWeekend?: number | null;
};

/**
 * Saves a season and its room prices. Room types left out of `rooms` are removed from the season.
 * Not one transaction: the season is saved first, so a failed room row leaves the season with the
 * rooms it already had; the error is shown and saving again completes it.
 */
export async function saveStayRate(values: StayRateInput, rooms: RoomPriceInput[], id?: string) {
  const r = id
    ? await supabase.from("stay_rates").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase.from("stay_rates").insert(values).select("id").maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة هذه الأسعار.");
  const rateId = r.data.id;
  if (rooms.length) {
    const up = await supabase.from("stay_rate_rooms").upsert(
      rooms.map((x) => ({
        rate_id: rateId,
        room_type_id: x.room_type_id,
        weekday_price: x.weekday,
        weekend_price: x.weekend,
        ...(x.minWeekday !== undefined ? { min_weekday_price: x.minWeekday } : {}),
        ...(x.minWeekend !== undefined ? { min_weekend_price: x.minWeekend } : {}),
      })),
      { onConflict: "rate_id,room_type_id" },
    );
    if (up.error) fail(up.error, "تم حفظ الموسم لكن تعذر حفظ أسعار الغرف.");
  }
  if (id) {
    const keep = rooms.map((x) => x.room_type_id);
    let del = supabase.from("stay_rate_rooms").delete().eq("rate_id", rateId);
    if (keep.length) del = del.not("room_type_id", "in", `(${keep.join(",")})`);
    const d = await del;
    if (d.error) fail(d.error, "تعذر حذف أسعار الغرف المحذوفة.");
  }
  return rateId;
}

/** The hotel's own supplier account; created and linked automatically when missing. */
export async function ensureHotelSupplier(hotelId: string): Promise<string> {
  const r = await supabase.rpc("hotel_ensure_supplier", { _hotel: hotelId });
  if (r.error) fail(r.error, "تعذر تجهيز حساب الفندق كمورد.");
  return r.data as unknown as string;
}

/** "__hotel" in a supplier select means "the hotel itself". */
export const HOTEL_ITSELF = "__hotel";

/** Resolves a supplier select value to a party id (creating the hotel's own account if needed). */
export async function resolveSupplier(value: string, hotelId: string): Promise<string> {
  return value === HOTEL_ITSELF ? ensureHotelSupplier(hotelId) : value;
}

// ------------------------------------------------------------------ sell pricing (finance)
export type CostSeasonRow = StayRate & {
  supplier: { code: string; name: string } | null;
  rooms: StayRateRoom[];
  dates: { count: number }[];
};
export type SellSeasonRow = StayRate & {
  customer: { code: string; name: string } | null;
  category: { name: string } | null;
  rooms: StayRateRoom[];
  dates: { count: number }[];
};

/** All cost seasons (what contracting entered) and all sell seasons, for the sell-pricing screen. */
export const sellPricingQuery = queryOptions({
  queryKey: ["ops", "sell-pricing"] as const,
  queryFn: async () => {
    const [cost, sell] = await Promise.all([
      supabase
        .from("stay_rates")
        .select(
          "*, supplier:parties!stay_rates_supplier_party_id_fkey(code,name), rooms:stay_rate_rooms(*), dates:stay_rate_dates(count)",
        )
        .eq("kind", "cost")
        .neq("status", "archived")
        .order("valid_from", { ascending: false })
        .limit(2000),
      supabase
        .from("stay_rates")
        .select(
          "*, customer:parties!stay_rates_customer_party_id_fkey(code,name), category:party_categories(name), rooms:stay_rate_rooms(*), dates:stay_rate_dates(count)",
        )
        .eq("kind", "sell")
        .neq("status", "archived")
        .limit(4000),
    ]);
    if (cost.error) fail(cost.error, "تعذر تحميل أسعار التكلفة.");
    if (sell.error) fail(sell.error, "تعذر تحميل أسعار البيع.");
    return {
      cost: cost.data as unknown as CostSeasonRow[],
      sell: sell.data as unknown as SellSeasonRow[],
    };
  },
});

export function rateDatesQuery(rateId: string) {
  return queryOptions({
    queryKey: opsKeys.rateDates(rateId),
    queryFn: async () => {
      const r = await supabase
        .from("stay_rate_dates")
        .select("*")
        .eq("rate_id", rateId)
        .order("rate_date")
        .limit(2000);
      if (r.error) fail(r.error, "تعذر تحميل أسعار الأيام.");
      return r.data;
    },
  });
}

/** One price for each selected night (inclusive range, optional weekday filter). */
export async function saveRateDates(v: {
  rate: string;
  roomType: string;
  from: string;
  to: string;
  weekdays: number[] | null;
  price: number;
  minPrice?: number | null;
  note: string;
}) {
  const days: string[] = [];
  for (let d = v.from; d <= v.to; d = addDays(d, 1)) {
    if (!v.weekdays || v.weekdays.includes(isoWeekday(d))) days.push(d);
    if (days.length > 400) throw new Error("الفترة طويلة جدًا (الحد 400 يوم)");
  }
  if (!days.length) throw new Error("لا توجد أيام مطابقة في الفترة");
  const r = await supabase.from("stay_rate_dates").upsert(
    days.map((rate_date) => ({
      rate_id: v.rate,
      room_type_id: v.roomType,
      rate_date,
      price: v.price,
      ...(v.minPrice !== undefined ? { min_price: v.minPrice } : {}),
      note: v.note,
    })),
    { onConflict: "rate_id,room_type_id,rate_date" },
  );
  if (r.error) fail(r.error);
  return days.length;
}

export async function removeRateDate(id: string) {
  const r = await supabase.from("stay_rate_dates").delete().eq("id", id);
  if (r.error) fail(r.error);
}

// ------------------------------------------------------------------ calendar / allotment / search
export type CalendarCell = Database["public"]["Functions"]["hotel_calendar"]["Returns"][number];

export function hotelCalendarQuery(a: {
  hotel: string;
  from: string;
  to: string;
  meal: string;
  currency: string;
  customer: string | null;
  supplier: string | null;
}) {
  return queryOptions({
    queryKey: [...opsKeys.calendar(a.hotel), a] as const,
    queryFn: async () => {
      const r = await supabase.rpc("hotel_calendar", {
        _hotel: a.hotel,
        _from: a.from,
        _to: a.to,
        _meal: a.meal,
        _currency: a.currency,
        ...(a.customer ? { _customer: a.customer } : {}),
        ...(a.supplier ? { _supplier: a.supplier } : {}),
      });
      if (r.error) fail(r.error, "تعذر تحميل التقويم.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export async function setAllotment(v: {
  hotel: string;
  roomType: string;
  from: string;
  to: string;
  rooms: number | null;
  stopSale: boolean | null;
  weekdays: number[] | null;
  note: string;
}) {
  const r = await supabase.rpc("set_allotment", {
    _hotel: v.hotel,
    _room_type: v.roomType,
    _from: v.from,
    _to: v.to,
    _note: v.note,
    ...(v.rooms !== null ? { _rooms: v.rooms } : {}),
    ...(v.stopSale !== null ? { _stop_sale: v.stopSale } : {}),
    ...(v.weekdays ? { _weekdays: v.weekdays } : {}),
  });
  if (r.error) fail(r.error);
  return r.data as unknown as { days: number; overbooked_days: number };
}

export type HotelOffer = Database["public"]["Functions"]["search_hotel_offers"]["Returns"][number];
export type HotelSearch = {
  checkIn: string;
  checkOut: string;
  governorate: string;
  destination: string;
  q: string;
  stars: number | null;
  meal: string;
  currency: string;
  customer: string | null;
  rooms: number;
  maxAvg: number | null;
  onlyAvailable: boolean;
};

export function hotelSearchQuery(s: HotelSearch) {
  return queryOptions({
    queryKey: [...opsKeys.hotelSearch, s] as const,
    queryFn: async () => {
      const r = await supabase.rpc("search_hotel_offers", {
        _check_in: s.checkIn,
        _check_out: s.checkOut,
        _q: s.q,
        _currency: s.currency,
        _rooms: s.rooms,
        _only_available: s.onlyAvailable,
        ...(s.governorate ? { _governorate: s.governorate } : {}),
        ...(s.destination ? { _destination: s.destination } : {}),
        ...(s.stars ? { _stars: s.stars } : {}),
        ...(s.meal ? { _meal_plan: s.meal } : {}),
        ...(s.customer ? { _customer: s.customer } : {}),
        ...(s.maxAvg ? { _max_avg: s.maxAvg } : {}),
      });
      if (r.error) fail(r.error, "تعذر البحث.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export const transferRatesQuery = queryOptions({
  queryKey: opsKeys.transferRates,
  queryFn: async () => {
    const r = await supabase
      .from("transfer_rates")
      .select(
        "*, supplier:parties!transfer_rates_supplier_party_id_fkey(code,name), customer:parties!transfer_rates_customer_party_id_fkey(code,name), vehicle:vehicle_types(name_ar)",
      )
      .order("valid_from", { ascending: false })
      .limit(1000);
    if (r.error) fail(r.error, "تعذر تحميل أسعار النقل.");
    return r.data as unknown as (TransferRate & {
      supplier: { code: string; name: string } | null;
      customer: { code: string; name: string } | null;
      vehicle: { name_ar: string } | null;
    })[];
  },
});

export type TransferRateInput = {
  kind: "cost" | "sell";
  supplier_party_id: string | null;
  customer_party_id: string | null;
  route_from: string;
  route_to: string;
  vehicle_type_id: string | null;
  currency: string;
  valid_from: string;
  valid_to: string;
  price_per_seat: number;
  status: string;
  notes: string;
};

export async function saveTransferRate(values: TransferRateInput, id?: string) {
  const r = id
    ? await supabase.from("transfer_rates").update(values).eq("id", id).select("id").maybeSingle()
    : await supabase.from("transfer_rates").insert(values).select("id").maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة أسعار النقل.");
}

export type NightPrice = {
  date: string;
  price: number;
  /** lowest price allowed without GM approval (sell only) */
  min?: number;
  weekend: boolean;
  special: boolean;
};
export type RoomSummary = {
  total: number | null;
  avg: number | null;
  min_total?: number | null;
  min_avg?: number | null;
  complete: boolean;
  nights: NightPrice[];
};
/** ops_private.price_summary: room codes plus _child/_seasons/_scopes/_uncovered. */
export type PriceSummary = Record<string, unknown> & {
  _child: { total: number | null; min_total?: number | null; complete: boolean };
  _seasons: string[];
  _scopes: string[];
  _uncovered: number;
};
export const roomSummary = (s: PriceSummary | null | undefined, code: string) =>
  (s && !code.startsWith("_") ? (s[code] as RoomSummary | undefined) : undefined) ?? null;

export type StayQuote = {
  nights: number;
  sell: PriceSummary;
  cost: PriceSummary | null;
  cost_found: boolean;
  cost_complete: Record<string, boolean>;
  availability: Record<
    string,
    { tracked: boolean; tracked_nights: number; available: number | null; stop_sale: boolean }
  >;
  issues: string[];
};

export async function quoteStay(args: {
  accommodation: string;
  supplier: string | null;
  customer: string;
  checkIn: string;
  checkOut: string;
  mealPlan: string;
  currency: string;
}): Promise<StayQuote> {
  const r = await supabase.rpc("quote_stay", {
    _accommodation: args.accommodation,
    _supplier: nullable(args.supplier),
    _customer: args.customer,
    _check_in: args.checkIn,
    _check_out: args.checkOut,
    _meal_plan: args.mealPlan,
    _currency: args.currency,
  });
  if (r.error) fail(r.error, "تعذر حساب السعر.");
  return r.data as unknown as StayQuote;
}

export type TransferQuote = {
  sell: { rate_id: string; per_seat: number } | null;
  cost_found: boolean;
  cost: { rate_id: string; per_seat: number } | null;
};

export async function quoteTransfer(args: {
  supplier: string | null;
  customer: string;
  from: string;
  to: string;
  vehicle: string | null;
  date: string;
  currency: string;
}): Promise<TransferQuote> {
  const r = await supabase.rpc("quote_transfer", {
    _supplier: nullable(args.supplier),
    _customer: args.customer,
    _from: args.from,
    _to: args.to,
    _vehicle: nullable(args.vehicle),
    _date: args.date,
    _currency: args.currency,
  });
  if (r.error) fail(r.error, "تعذر حساب سعر النقل.");
  return r.data as unknown as TransferQuote;
}

// ------------------------------------------------------------------ pricing requests
export type PricingRequestRow = PricingRequest & {
  customer: { code: string; name: string } | null;
  accommodation: { name: string } | null;
  destination: { name: string } | null;
};

export function pricingRequestsQuery(status: string) {
  return queryOptions({
    queryKey: opsKeys.requests(status),
    queryFn: async () => {
      let q = supabase
        .from("pricing_requests")
        .select(
          "*, customer:parties!pricing_requests_customer_party_id_fkey(code,name), accommodation:accommodations(name), destination:destinations(name)",
        )
        .order("created_at", { ascending: false })
        .limit(300);
      if (status !== "all") q = q.eq("status", status);
      const r = await q;
      if (r.error) fail(r.error, "تعذر تحميل طلبات التسعير.");
      return r.data as unknown as PricingRequestRow[];
    },
  });
}

type OfferRoomRow = StayRateRoom & { room_type: { code: string } | null };
export type OptionRow = PricingOption & {
  sell: (StayRate & { accommodation: { name: string } | null; rooms: OfferRoomRow[] }) | null;
  cost:
    (StayRate & { supplier: { code: string; name: string } | null; rooms: OfferRoomRow[] }) | null;
};

export function pricingOptionsQuery(requestId: string) {
  return queryOptions({
    queryKey: opsKeys.request(requestId),
    queryFn: async () => {
      const r = await supabase
        .from("pricing_request_options")
        .select(
          "*, sell:stay_rates!pricing_request_options_sell_rate_id_fkey(*, accommodation:accommodations(name), rooms:stay_rate_rooms(*, room_type:room_types(code))), cost:stay_rates!pricing_request_options_cost_rate_id_fkey(*, supplier:parties!stay_rates_supplier_party_id_fkey(code,name), rooms:stay_rate_rooms(*, room_type:room_types(code)))",
        )
        .eq("request_id", requestId)
        .order("created_at");
      if (r.error) fail(r.error, "تعذر تحميل العروض.");
      return r.data as unknown as OptionRow[];
    },
  });
}

export type PricingRequestInput = {
  customer_party_id: string | null;
  accommodation_id: string | null;
  hotel_name: string;
  destination_id: string | null;
  check_in: string;
  check_out: string;
  meal_plan: string;
  currency: string;
  rooms: Record<string, number>;
  adults: number;
  children: number;
  needed_by: string | null;
  notes: string;
};

export async function createPricingRequest(values: PricingRequestInput): Promise<string> {
  const r = await supabase
    .from("pricing_requests")
    .insert({ ...values, rooms: values.rooms as Json, ref: "" })
    .select("id")
    .single();
  if (r.error) fail(r.error);
  return r.data.id;
}

export async function transitionPricingRequest(
  id: string,
  action: "start" | "accept" | "decline" | "cancel",
  note = "",
  option: string | null = null,
) {
  const r = await supabase.rpc("pricing_request_transition", {
    _request: id,
    _action: action,
    _note: note,
    _option: nullable(option),
  });
  if (r.error) fail(r.error);
}

export type OfferRooms = Record<string, { weekday: number; weekend: number | null }>;

export type OfferInput = {
  request: string;
  accommodation: string;
  supplier: string;
  currency: string;
  mealPlan: string;
  validFrom: string;
  validTo: string;
  offerValidUntil: string;
  costRooms: OfferRooms;
  costChild: number;
  sellRooms: OfferRooms;
  sellChild: number;
  notes: string;
};

/** Saves a cost season and a customer-only sell season for the request in one database call. */
export async function addPricingOffer(v: OfferInput) {
  const r = await supabase.rpc("pricing_request_add_offer", {
    _request: v.request,
    _accommodation: v.accommodation,
    _supplier: v.supplier,
    _currency: v.currency,
    _meal_plan: v.mealPlan,
    _valid_from: v.validFrom,
    _valid_to: v.validTo,
    _offer_valid_until: v.offerValidUntil,
    _cost_rooms: v.costRooms as unknown as Json,
    _cost_child: v.costChild,
    _sell_rooms: v.sellRooms as unknown as Json,
    _sell_child: v.sellChild,
    _notes: v.notes,
  });
  if (r.error) fail(r.error);
}

// ------------------------------------------------------------------ reservations
export type ReservationSearch = {
  q: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  page: number;
};

export function reservationsQuery(s: ReservationSearch) {
  return queryOptions({
    queryKey: [...opsKeys.reservations, s] as const,
    queryFn: async () => {
      const r = await supabase.rpc("search_reservations", {
        _q: s.q,
        _status: s.status,
        _limit: PAGE_SIZE,
        _offset: (s.page - 1) * PAGE_SIZE,
        ...(s.dateFrom ? { _date_from: s.dateFrom } : {}),
        ...(s.dateTo ? { _date_to: s.dateTo } : {}),
      });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      const rows = r.data ?? [];
      return { rows, total: Number(rows[0]?.total_count ?? 0) };
    },
    placeholderData: (prev) => prev,
  });
}

export type ReservationDetail = {
  reservation: Reservation & { customer: { id: string; code: string; name: string } | null };
  stays: (Stay & {
    rooms: StayRoom[];
    accommodation: { name: string } | null;
    supplier: { code: string; name: string } | null;
  })[];
  transfers: (Transfer & {
    supplier: { code: string; name: string } | null;
    vehicle: { name_ar: string } | null;
  })[];
  extras: (Extra & { supplier: { code: string; name: string } | null })[];
  guests: Guest[];
  events: (ReservationEvent & { actor: { full_name: string } | null })[];
  totals: LineTotal[];
  stayCosts: StayCost[];
  transferCosts: TransferCost[];
  extraCosts: ExtraCost[];
};

export function reservationQuery(id: string) {
  return queryOptions({
    queryKey: opsKeys.reservation(id),
    queryFn: async (): Promise<ReservationDetail> => {
      const [res, stays, transfers, extras, guests, events, totals] = await Promise.all([
        supabase
          .from("reservations")
          .select("*, customer:parties!reservations_customer_party_id_fkey(id,code,name)")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("reservation_stays")
          .select(
            "*, rooms:reservation_stay_rooms(*), accommodation:accommodations(name), supplier:parties!reservation_stays_supplier_party_id_fkey(code,name)",
          )
          .eq("reservation_id", id)
          .order("check_in"),
        supabase
          .from("reservation_transfers")
          .select(
            "*, supplier:parties!reservation_transfers_supplier_party_id_fkey(code,name), vehicle:vehicle_types(name_ar)",
          )
          .eq("reservation_id", id)
          .order("service_date"),
        supabase
          .from("reservation_extras")
          .select("*, supplier:parties!reservation_extras_supplier_party_id_fkey(code,name)")
          .eq("reservation_id", id)
          .order("created_at"),
        supabase
          .from("reservation_guests")
          .select("*")
          .eq("reservation_id", id)
          .order("created_at"),
        supabase
          .from("reservation_events")
          .select("*, actor:profiles!reservation_events_actor_id_fkey(full_name)")
          .eq("reservation_id", id)
          .order("created_at", { ascending: false }),
        supabase.from("reservation_line_totals").select("*").eq("reservation_id", id),
      ]);
      for (const x of [res, stays, transfers, extras, guests, events, totals])
        if (x.error) fail(x.error, "تعذر تحميل الحجز.");
      if (!res.data) throw new Error("الحجز غير موجود أو ليس لديك صلاحية عرضه.");
      const stayIds = (stays.data ?? []).map((s) => s.id);
      const transferIds = (transfers.data ?? []).map((t) => t.id);
      const extraIds = (extras.data ?? []).map((e) => e.id);
      // Cost rows are filtered by RLS: empty for users without supplier_costs.view.
      const [sc, tc, ec] = await Promise.all([
        stayIds.length
          ? supabase.from("reservation_stay_costs").select("*").in("stay_id", stayIds)
          : Promise.resolve({ data: [] as StayCost[], error: null }),
        transferIds.length
          ? supabase.from("reservation_transfer_costs").select("*").in("transfer_id", transferIds)
          : Promise.resolve({ data: [] as TransferCost[], error: null }),
        extraIds.length
          ? supabase.from("reservation_extra_costs").select("*").in("extra_id", extraIds)
          : Promise.resolve({ data: [] as ExtraCost[], error: null }),
      ]);
      return {
        reservation: res.data as unknown as ReservationDetail["reservation"],
        stays: (stays.data ?? []) as unknown as ReservationDetail["stays"],
        transfers: (transfers.data ?? []) as unknown as ReservationDetail["transfers"],
        extras: (extras.data ?? []) as unknown as ReservationDetail["extras"],
        guests: guests.data ?? [],
        events: (events.data ?? []) as unknown as ReservationDetail["events"],
        totals: totals.data ?? [],
        stayCosts: sc.data ?? [],
        transferCosts: tc.data ?? [],
        extraCosts: ec.data ?? [],
      };
    },
  });
}

export async function createReservation(v: {
  customer: string;
  source: string;
  leadGuest: string;
  adults: number;
  children: number;
  notes: string;
  opsNotes: string;
  pricingRequest: string | null;
}) {
  const r = await supabase.rpc("reservation_create", {
    _customer: v.customer,
    _source: v.source,
    _lead_guest: v.leadGuest,
    _adults: v.adults,
    _children: v.children,
    _notes: v.notes,
    _ops_notes: v.opsNotes,
    ...(v.pricingRequest ? { _pricing_request: v.pricingRequest } : {}),
  });
  if (r.error) fail(r.error);
  return r.data as unknown as { id: string; ref: string };
}

export async function updateReservationHeader(
  id: string,
  v: {
    source: string;
    leadGuest: string;
    adults: number;
    children: number;
    notes: string;
    opsNotes: string;
  },
) {
  const r = await supabase.rpc("reservation_update_header", {
    _id: id,
    _source: v.source,
    _lead_guest: v.leadGuest,
    _adults: v.adults,
    _children: v.children,
    _notes: v.notes,
    _ops_notes: v.opsNotes,
  });
  if (r.error) fail(r.error);
}

export type StayInput = {
  reservation: string;
  accommodation: string;
  supplier: string;
  checkIn: string;
  checkOut: string;
  mealPlan: string;
  currency: string;
  rooms: { room_type_id: string; qty: number; sell_unit: number | null }[];
  children: number;
  childSellUnit: number | null;
  freeRooms: number;
  sellAdjustment: number;
  adjustmentReason: string;
  priceNote: string;
  manualCosts: { rooms: Record<string, number>; child: number } | null;
  notes: string;
};

export async function addStay(v: StayInput) {
  const r = await supabase.rpc("reservation_add_stay", {
    _reservation: v.reservation,
    _accommodation: v.accommodation,
    _supplier: v.supplier,
    _check_in: v.checkIn,
    _check_out: v.checkOut,
    _meal_plan: v.mealPlan,
    _currency: v.currency,
    _rooms: v.rooms.map((x) =>
      x.sell_unit === null ? { room_type_id: x.room_type_id, qty: x.qty } : x,
    ) as unknown as Json,
    _children: v.children,
    _free_rooms: v.freeRooms,
    _sell_adjustment: v.sellAdjustment,
    _adjustment_reason: v.adjustmentReason,
    _price_note: v.priceNote,
    _notes: v.notes,
    ...(v.childSellUnit !== null ? { _child_sell_unit: v.childSellUnit } : {}),
    ...(v.manualCosts ? { _manual_costs: v.manualCosts as unknown as Json } : {}),
  });
  if (r.error) fail(r.error);
}

export type TransferInput = {
  reservation: string;
  supplier: string;
  date: string;
  time: string;
  from: string;
  to: string;
  vehicle: string | null;
  seats: number;
  currency: string;
  sellPerSeat: number | null;
  sellAdjustment: number;
  adjustmentReason: string;
  priceNote: string;
  manualCostPerSeat: number | null;
  notes: string;
};

export async function addTransfer(v: TransferInput) {
  const r = await supabase.rpc("reservation_add_transfer", {
    _reservation: v.reservation,
    _supplier: v.supplier,
    _service_date: v.date,
    _service_time: nullable(v.time || null),
    _route_from: v.from,
    _route_to: v.to,
    _vehicle: nullable(v.vehicle),
    _seats: v.seats,
    _currency: v.currency,
    _sell_adjustment: v.sellAdjustment,
    _adjustment_reason: v.adjustmentReason,
    _price_note: v.priceNote,
    _notes: v.notes,
    ...(v.sellPerSeat !== null ? { _sell_per_seat: v.sellPerSeat } : {}),
    ...(v.manualCostPerSeat !== null ? { _manual_cost_per_seat: v.manualCostPerSeat } : {}),
  });
  if (r.error) fail(r.error);
}

export async function addExtra(v: {
  reservation: string;
  description: string;
  supplier: string | null;
  date: string;
  qty: number;
  currency: string;
  sellUnit: number;
  costUnit: number | null;
  notes: string;
}) {
  const r = await supabase.rpc("reservation_add_extra", {
    _reservation: v.reservation,
    _description: v.description,
    _supplier: nullable(v.supplier),
    _service_date: nullable(v.date || null),
    _qty: v.qty,
    _currency: v.currency,
    _sell_unit: v.sellUnit,
    _notes: v.notes,
    ...(v.costUnit !== null ? { _cost_unit: v.costUnit } : {}),
  });
  if (r.error) fail(r.error);
}

export async function setLineStatus(
  kind: LineKind,
  line: string,
  status: string,
  opts: {
    confirmationNo?: string;
    reason?: string;
    cancelFee?: number;
    cancelFeeCost?: number;
  } = {},
) {
  const r = await supabase.rpc("reservation_line_status", {
    _kind: kind,
    _line: line,
    _status: status,
    _confirmation_no: opts.confirmationNo ?? "",
    _reason: opts.reason ?? "",
    _cancel_fee: opts.cancelFee ?? 0,
    _cancel_fee_cost: opts.cancelFeeCost ?? 0,
  });
  if (r.error) fail(r.error);
}

export async function amendSell(
  kind: LineKind,
  line: string,
  values: Record<string, unknown>,
  reason: string,
) {
  const r = await supabase.rpc("reservation_amend_sell", {
    _kind: kind,
    _line: line,
    _values: values as Json,
    _reason: reason,
  });
  if (r.error) fail(r.error);
}

export async function setCost(
  kind: LineKind,
  line: string,
  values: Record<string, unknown>,
  reason: string,
) {
  const r = await supabase.rpc("reservation_set_cost", {
    _kind: kind,
    _line: line,
    _values: values as Json,
    _reason: reason,
  });
  if (r.error) fail(r.error);
}

export async function removeDraftLine(kind: LineKind, line: string) {
  const r = await supabase.rpc("reservation_remove_draft_line", { _kind: kind, _line: line });
  if (r.error) fail(r.error);
}

export async function setReservationStatus(
  id: string,
  action: "submit" | "complete" | "cancel",
  reason = "",
) {
  const r = await supabase.rpc("reservation_set_status", {
    _id: id,
    _action: action,
    _reason: reason,
  });
  if (r.error) fail(r.error);
}

export async function saveGuest(v: {
  reservation: string;
  id: string | null;
  stay: string | null;
  name: string;
  type: "adult" | "child";
  phone: string;
  notes: string;
}) {
  const r = await supabase.rpc("reservation_save_guest", {
    _reservation: v.reservation,
    _id: nullable(v.id),
    _stay: nullable(v.stay),
    _full_name: v.name,
    _guest_type: v.type,
    _phone: v.phone,
    _notes: v.notes,
  });
  if (r.error) fail(r.error);
}

export async function removeGuest(id: string) {
  const r = await supabase.rpc("reservation_remove_guest", { _id: id });
  if (r.error) fail(r.error);
}
