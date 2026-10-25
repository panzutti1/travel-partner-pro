// Phase 3 data access. Reads use RLS (cost tables return nothing without supplier_costs.view);
// every write goes through a database function that re-checks permissions and prices.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage, PAGE_SIZE } from "@/features/master-data/model";

type Tables = Database["public"]["Tables"];
export type StayRate = Tables["stay_rates"]["Row"];
export type TransferRate = Tables["transfer_rates"]["Row"];
export type PricingRequest = Tables["pricing_requests"]["Row"];
export type PricingOption = Tables["pricing_request_options"]["Row"];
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

// ------------------------------------------------------------------ rates
export function stayRatesQuery(accommodationId: string) {
  return queryOptions({
    queryKey: opsKeys.rates(accommodationId),
    queryFn: async () => {
      const r = await supabase
        .from("stay_rates")
        .select(
          "*, supplier:parties!stay_rates_supplier_party_id_fkey(code,name), customer:parties!stay_rates_customer_party_id_fkey(code,name), category:party_categories(name)",
        )
        .eq("accommodation_id", accommodationId)
        .order("valid_from", { ascending: false })
        .limit(500);
      if (r.error) fail(r.error, "تعذر تحميل الأسعار.");
      return r.data as unknown as (StayRate & {
        supplier: { code: string; name: string } | null;
        customer: { code: string; name: string } | null;
        category: { name: string } | null;
      })[];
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
  dbl_rate: number;
  tbl_person_discount: number;
  sgl_factor: number;
  child_factor: number;
  overrides: Record<string, number>;
  status: string;
  notes: string;
};

export async function saveStayRate(values: StayRateInput, id?: string) {
  const payload = { ...values, overrides: values.overrides as Json };
  const r = id
    ? await supabase.from("stay_rates").update(payload).eq("id", id).select("id").maybeSingle()
    : await supabase.from("stay_rates").insert(payload).select("id").maybeSingle();
  if (r.error) fail(r.error);
  if (!r.data) throw new Error("ليس لديك صلاحية إدارة هذه الأسعار.");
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

export type StayQuote = {
  nights: number;
  sell: {
    rate_id: string;
    source: "customer" | "category" | "general";
    origin: string;
    rooms: Record<string, number | null>;
    child: number;
    free: number;
  } | null;
  cost_found: boolean;
  cost: {
    rate_id: string;
    rooms: Record<string, number | null>;
    child: number;
    free: number;
  } | null;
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

export type OptionRow = PricingOption & {
  sell: (StayRate & { accommodation: { name: string } | null }) | null;
  cost: (StayRate & { supplier: { code: string; name: string } | null }) | null;
};

export function pricingOptionsQuery(requestId: string) {
  return queryOptions({
    queryKey: opsKeys.request(requestId),
    queryFn: async () => {
      const r = await supabase
        .from("pricing_request_options")
        .select(
          "*, sell:stay_rates!pricing_request_options_sell_rate_id_fkey(*, accommodation:accommodations(name)), cost:stay_rates!pricing_request_options_cost_rate_id_fkey(*, supplier:parties!stay_rates_supplier_party_id_fkey(code,name))",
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

export type OptionInput = {
  request: string;
  accommodation: string;
  supplier: string;
  currency: string;
  mealPlan: string;
  validFrom: string;
  validTo: string;
  offerValidUntil: string;
  cost: {
    dbl: number;
    tblDiscount: number;
    sglFactor: number;
    childFactor: number;
    overrides: Record<string, number>;
  };
  sell: {
    dbl: number;
    tblDiscount: number;
    sglFactor: number;
    childFactor: number;
    overrides: Record<string, number>;
  };
  notes: string;
};

export async function addPricingOption(v: OptionInput) {
  const r = await supabase.rpc("pricing_request_add_option", {
    _request: v.request,
    _accommodation: v.accommodation,
    _supplier: v.supplier,
    _currency: v.currency,
    _meal_plan: v.mealPlan,
    _valid_from: v.validFrom,
    _valid_to: v.validTo,
    _offer_valid_until: v.offerValidUntil,
    _cost_dbl: v.cost.dbl,
    _cost_tbl_discount: v.cost.tblDiscount,
    _cost_sgl_factor: v.cost.sglFactor,
    _cost_child_factor: v.cost.childFactor,
    _cost_overrides: v.cost.overrides as Json,
    _sell_dbl: v.sell.dbl,
    _sell_tbl_discount: v.sell.tblDiscount,
    _sell_sgl_factor: v.sell.sglFactor,
    _sell_child_factor: v.sell.childFactor,
    _sell_overrides: v.sell.overrides as Json,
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
