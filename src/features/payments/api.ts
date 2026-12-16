// Payment terms (شروط الدفع), payment plans and arrival collections (تحصيل الوصول):
// thin wrappers over public.payment_terms_*, customer_balance, arrival_collect, cashbox_confirm,
// arrivals_board, staff_pick and cash_account_set_custodian.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type HotelPay = "none" | "part" | "full";
/** One instalment of what we pay the hotel / supplier (see ops_private.sup_rules_clean). */
export type SupAnchor = "sent" | "confirmed" | "start" | "end" | "month";
export type SupRule = {
  anchor: SupAnchor;
  days: number;
  kind: "pct" | "fixed" | "rest";
  value: number;
};
export type PaymentTerms = {
  id: string;
  accommodation_id: string | null;
  party_id: string | null;
  min_prepay_pct: number;
  arrival_account_id: string | null;
  arrival_account_name: string | null;
  hotel_pay: HotelPay;
  hotel_max_pct: number;
  notes: string;
  supplier_schedule: SupRule[];
};
export type TermsInput = {
  accommodation_id?: string;
  party_id?: string;
  min_prepay_pct: number;
  arrival_account_id: string | null;
  hotel_pay: HotelPay;
  hotel_max_pct: number;
  notes: string;
  supplier_schedule?: SupRule[];
};

const readTerms = (v: unknown): PaymentTerms | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    id: String(o["id"]),
    accommodation_id: (o["accommodation_id"] as string | null) ?? null,
    party_id: (o["party_id"] as string | null) ?? null,
    min_prepay_pct: Number(o["min_prepay_pct"] ?? 0),
    arrival_account_id: (o["arrival_account_id"] as string | null) ?? null,
    arrival_account_name: (o["arrival_account_name"] as string | null) ?? null,
    hotel_pay: (o["hotel_pay"] as HotelPay) ?? "none",
    hotel_max_pct: Number(o["hotel_max_pct"] ?? 0),
    notes: String(o["notes"] ?? ""),
    supplier_schedule: Array.isArray(o["supplier_schedule"])
      ? (o["supplier_schedule"] as SupRule[]).map((r) => ({
          anchor: r.anchor,
          days: Number(r.days ?? 0),
          kind: r.kind,
          value: Number(r.value ?? 0),
        }))
      : [],
  };
};

export const payKeys = {
  terms: (hotels: readonly string[], parties: readonly string[]) =>
    ["pay", "terms", [...hotels].sort().join(","), [...parties].sort().join(",")] as const,
  balance: (party: string) => ["pay", "balance", party] as const,
  arrivals: (account: string, q: string) => ["pay", "arrivals", account, q] as const,
};

export type Cashbox = { id: string; name: string; currency: string };
export type TermsLookup = {
  hotels: Record<string, PaymentTerms>;
  parties: Record<string, PaymentTerms>;
  cashboxes: Cashbox[];
};

export function termsQuery(hotels: readonly string[], parties: readonly string[]) {
  return queryOptions({
    queryKey: payKeys.terms(hotels, parties),
    queryFn: async (): Promise<TermsLookup> => {
      const r = await supabase.rpc("payment_terms_lookup", {
        _hotels: [...hotels],
        _parties: [...parties],
      });
      if (r.error) fail(r.error, "تعذر تحميل شروط الدفع.");
      const d = (r.data ?? {}) as {
        hotels?: Record<string, unknown>;
        parties?: Record<string, unknown>;
        cashboxes?: Cashbox[];
      };
      const map = (x: Record<string, unknown> | undefined) =>
        Object.fromEntries(
          Object.entries(x ?? {})
            .map(([k, v]) => [k, readTerms(v)] as const)
            .filter((e): e is [string, PaymentTerms] => e[1] !== null),
        );
      return { hotels: map(d.hotels), parties: map(d.parties), cashboxes: d.cashboxes ?? [] };
    },
    staleTime: 60_000,
  });
}

export async function saveTerms(input: TermsInput): Promise<PaymentTerms> {
  const r = await supabase.rpc("payment_terms_save", { _p: input });
  if (r.error) fail(r.error, "تعذر حفظ شروط الدفع.");
  return readTerms(r.data)!;
}

export function balanceQuery(party: string) {
  return queryOptions({
    queryKey: payKeys.balance(party),
    queryFn: async (): Promise<Record<string, number>> => {
      const r = await supabase.rpc("customer_balance", { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل رصيد العميل.");
      return Object.fromEntries(
        Object.entries((r.data ?? {}) as Record<string, unknown>).map(([k, v]) => [k, Number(v)]),
      );
    },
    enabled: Boolean(party),
    staleTime: 30_000,
  });
}

// ------------------------------------------------------------------ the plan on a booking
export type PaymentPlan = {
  currency: string;
  total: number;
  prepay_pct: number;
  prepay_min: number;
  confirmed: number;
  arrival_amount: number;
  arrival_account_id: string | null;
  arrival_account_name: string | null;
  arrival_collected: number;
  arrival_pending: number;
  hotel_amount: number;
  /** the part agreed at the supplier not recorded yet (room by room, owner 2026-11-24) */
  hotel_left: number;
  /** every amount recorded at the supplier, on its own day */
  hotel_parts: { amount: number; date: string; note: string }[];
  hotel_recorded: { ref: string; amount: number; date: string } | null;
  custodian: string | null;
  can_confirm: boolean;
  /** the hotel's / supplier's terms — what the plan may hold */
  terms: PaymentTerms | null;
  /** the booking team may still change it (before sending, nothing collected yet) */
  editable: boolean;
  /** planned ABOVE the booking (owner 2026-12-15): his balance once paid; `extra_left` = not paid yet */
  extra_planned: number;
  extra_way: "transfer" | "cash" | "arrival" | "hotel" | null;
  extra_left: number;
  /** planned BELOW what is left (owner 2026-12-16): stays owed as the customer's debt with no date */
  debt_planned: number;
  /** that debt still open for the booking and the ones made with it */
  debt_left: number;
};

export function readPlan(v: unknown): PaymentPlan | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = (k: string) => Number(o[k] ?? 0);
  return {
    currency: String(o["currency"] ?? "EGP"),
    total: n("total"),
    prepay_pct: n("prepay_pct"),
    prepay_min: n("prepay_min"),
    confirmed: n("confirmed"),
    arrival_amount: n("arrival_amount"),
    arrival_account_id: (o["arrival_account_id"] as string | null) ?? null,
    arrival_account_name: (o["arrival_account_name"] as string | null) ?? null,
    arrival_collected: n("arrival_collected"),
    arrival_pending: n("arrival_pending"),
    hotel_amount: n("hotel_amount"),
    hotel_left: o["hotel_left"] === undefined ? n("hotel_amount") : n("hotel_left"),
    hotel_parts: Array.isArray(o["hotel_parts"])
      ? (o["hotel_parts"] as Record<string, unknown>[]).map((x) => ({
          amount: Number(x["amount"] ?? 0),
          date: String(x["date"] ?? ""),
          note: String(x["note"] ?? ""),
        }))
      : [],
    hotel_recorded: (o["hotel_recorded"] as PaymentPlan["hotel_recorded"]) ?? null,
    custodian: (o["custodian"] as string | null) ?? null,
    can_confirm: Boolean(o["can_confirm"]),
    terms: readTerms(o["terms"]),
    editable: Boolean(o["editable"]),
    extra_planned: n("extra_planned"),
    extra_way: (["transfer", "cash", "arrival", "hotel"].includes(String(o["extra_way"]))
      ? o["extra_way"]
      : null) as PaymentPlan["extra_way"],
    extra_left: n("extra_left"),
    debt_planned: n("debt_planned"),
    debt_left: n("debt_left"),
  };
}

/** «طريقة الدفع» from the booking file: part on arrival, part at the hotel (before sending). */
/** Plan an amount the supplier collects from the customer directly (any booking, no terms needed). */
export async function setSupplierCollect(id: string, amount: number): Promise<void> {
  const r = await supabase.rpc("booking_supplier_collect_set", {
    _reservation: id,
    _amount: amount,
  });
  if (r.error) fail(r.error, "تعذر حفظ التحصيل عند المورد.");
}

/** «العميل دفع عند المورد خلاص»: record it now (any service sent to the supplier, before or after check-in). */
export async function recordSupplierCollected(id: string, amount: number): Promise<void> {
  const r = await supabase.rpc("booking_supplier_collected", {
    _reservation: id,
    _amount: amount,
  });
  if (r.error) fail(r.error, "تعذر تسجيل اللي اتدفع عند المورد.");
}

/** The plan's parts; `box` = the cashbox the customer pays into on arrival (owner 2026-12-05). */
export async function setPlan(id: string, arrival: number, hotel: number, box = ""): Promise<void> {
  type Rpc = (
    fn: string,
    a: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  const r = await (supabase.rpc as unknown as Rpc).bind(supabase)("booking_payment_plan_set_box", {
    _reservation: id,
    _arrival: arrival,
    _hotel: hotel,
    _box: box || null,
  });
  if (r.error) fail(r.error, "تعذر حفظ طريقة الدفع.");
}

/** «خصم من رصيد العميل» on a booking; returns what was used. */
export async function spendBalance(id: string, amount: number): Promise<number> {
  const r = await supabase.rpc("booking_use_balance", { _reservation: id, _amount: amount });
  if (r.error) fail(r.error, "تعذر الخصم من الرصيد.");
  return Number((r.data as { used?: number } | null)?.used ?? 0);
}

export async function collectOnArrival(args: {
  key: string;
  id: string;
  amount: number;
  receiver: string;
  note: string;
}) {
  const r = await supabase.rpc("arrival_collect", {
    _key: args.key,
    _reservation: args.id,
    _amount: args.amount,
    _receiver: args.receiver,
    _note: args.note,
  });
  if (r.error) fail(r.error, "تعذر تسجيل التحصيل.");
}

export async function confirmCashbox(doc: string, received: boolean, note: string) {
  const r = await supabase.rpc("cashbox_confirm", { _doc: doc, _received: received, _note: note });
  if (r.error) fail(r.error, "تعذر تأكيد التحصيل.");
}

// ------------------------------------------------------------------ arrivals board
export type ArrivalPending = {
  document_id: string;
  ref: string;
  amount: number;
  receiver: string;
  by: string | null;
  at: string;
};
export type ArrivalRow = {
  reservation_id: string;
  ref: string;
  stage: string;
  kind: string;
  customer: string;
  phone: string | null;
  title: string;
  start: string;
  end: string;
  account_id: string;
  account: string;
  currency: string;
  arrival_amount: number;
  outstanding: number;
  /** planned ABOVE the booking on arrival, not paid yet (owner 2026-12-15) */
  extra?: number;
  can_confirm: boolean;
  can_collect: boolean;
  pending: ArrivalPending[];
  confirmed: number;
};
export type ArrivalAccount = {
  id: string;
  name: string;
  currency: string;
  custodian: string | null;
  mine: boolean;
};
export type ArrivalsBoard = { today: string; accounts: ArrivalAccount[]; rows: ArrivalRow[] };

export function arrivalsQuery(account: string, q: string) {
  return queryOptions({
    queryKey: payKeys.arrivals(account, q),
    queryFn: async (): Promise<ArrivalsBoard> => {
      const r = await supabase.rpc(
        "arrivals_board",
        account ? { _account: account, _q: q } : { _q: q },
      );
      if (r.error) fail(r.error, "تعذر تحميل تحصيل الوصول.");
      const d = (r.data ?? {}) as Partial<ArrivalsBoard>;
      return {
        today: d.today ?? "",
        accounts: d.accounts ?? [],
        rows: (d.rows ?? []).map((x) => ({
          ...x,
          arrival_amount: Number(x.arrival_amount),
          outstanding: Number(x.outstanding),
          extra: Number(x.extra ?? 0),
          confirmed: Number(x.confirmed),
          pending: (x.pending ?? []).map((p) => ({ ...p, amount: Number(p.amount) })),
        })),
      };
    },
  });
}

// ------------------------------------------------------------------ cashbox custodian
export const staffQuery = queryOptions({
  queryKey: ["pay", "staff"] as const,
  queryFn: async () => {
    const r = await supabase.rpc("staff_pick");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين.");
    return r.data ?? [];
  },
  staleTime: 5 * 60_000,
});

export async function setCustodian(account: string, user: string | null) {
  const r = await supabase.rpc("cash_account_set_custodian", {
    _account: account,
    _user: user as string,
  });
  if (r.error) fail(r.error, "تعذر حفظ مسؤول الخزنة.");
}

// ------------------------------------------------------------------ what we owe the supplier, by instalment
export type SupInstalment = SupRule & {
  due_date: string | null;
  amount: number;
  paid: number;
  remaining: number;
};
export type SupSchedule = {
  currency: string;
  cost: number;
  at_hotel: number;
  base: number;
  paid: number;
  remaining: number;
  default: boolean;
  items: SupInstalment[];
  next: SupInstalment | null;
  fixed_due: string | null;
};

export function schedulesQuery(ids: readonly string[]) {
  return queryOptions({
    queryKey: ["pay", "sup-schedules", [...ids].sort().join(",")] as const,
    queryFn: async (): Promise<Record<string, SupSchedule>> => {
      const r = await supabase.rpc("supplier_schedules", { _ids: [...ids] });
      if (r.error) fail(r.error, "تعذر تحميل أقساط الموردين.");
      return (r.data ?? {}) as unknown as Record<string, SupSchedule>;
    },
    enabled: ids.length > 0,
    staleTime: 30_000,
  });
}
