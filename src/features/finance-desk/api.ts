// Finance desk data: supplier payables, all bookings for collection, and the setters for payment terms.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";

type Fns = Database["public"]["Functions"];
/** The old per-period shape (kept for anything still typed against it). */
export type PeriodPayable = Fns["supplier_payables"]["Returns"][number];

/**
 * What we owe a supplier on ONE commercial booking (booking group × supplier × currency), from
 * `supplier_group_payables` (owner 2026-11-24). `reservation_id` / `ref` = the period a new request is
 * attached to; the server checks every request against the whole group. `remaining` = `supplier_payable`
 * = THE one number (owner 2026-11-24): cost − our payments − collections recorded − offsets − what the
 * customer pays the hotel directly as agreed (`customer_pays_hotel`). The older confirmed / expected keys
 * now carry the same number. `cost` is null when a period has no cost yet (`status` 'incomplete_cost').
 */
export type Payable = {
  reservation_id: string;
  ref: string;
  kind: string | null;
  stage: string | null;
  title: string | null;
  customer_name: string | null;
  start_date: string | null;
  supplier_id: string;
  supplier_name: string;
  supplier_phone: string | null;
  terms_days: number | null;
  currency: string;
  cost: number | null;
  paid: number;
  requested: number;
  remaining: number;
  due_date: string;
  due_fixed: boolean;
  is_demo: boolean;
  group_id: string;
  status: "ok" | "incomplete_cost" | "mixed_customers" | "no_supplier_services";
  periods: number;
  refs: string[];
  reservation_ids: string[];
  supplier_paid_confirmed: number;
  direct_collected_confirmed: number;
  offset_confirmed: number;
  direct_collection_planned: number;
  requests_open: number;
  supplier_remaining_confirmed: number | null;
  supplier_remaining_expected: number | null;
  our_credit_expected: number | null;
  supplier_payable?: number | null;
  our_credit?: number | null;
  customer_pays_hotel?: number;
  hotel_name?: string | null;
  request_room: number | null;
  missing_cost_lines: number;
};

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const fdKeys = {
  all: ["fd"] as const,
  payables: ["fd", "payables"] as const,
  board: (q: string) => ["fd", "board", q] as const,
  terms: (party: string) => ["fd", "terms", party] as const,
};

export const payablesQuery = queryOptions({
  queryKey: fdKeys.payables,
  queryFn: async (): Promise<Payable[]> => {
    // one row per commercial booking × supplier × currency (not per period)
    const r = await supabase.rpc("supplier_group_payables" as never);
    if (r.error) fail(r.error, "تعذر تحميل مستحقات الموردين.");
    return ((r.data ?? []) as unknown as Payable[]).map((x) => ({
      ...x,
      cost: x.cost === null ? null : Number(x.cost),
      paid: Number(x.paid ?? 0),
      requested: Number(x.requested ?? 0),
      remaining: Number(x.remaining ?? 0),
    }));
  },
});

/** Hotel and service bookings together (collection works across both). */
export function allBookingsQuery(q: string) {
  return queryOptions({
    queryKey: fdKeys.board(q),
    queryFn: async () => {
      const r = await supabase.rpc("booking_board", { _kind: "", _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export function paymentTermsQuery(party: string) {
  return queryOptions({
    queryKey: fdKeys.terms(party),
    queryFn: async (): Promise<number> => {
      const r = await supabase
        .from("parties")
        .select("payment_due_days")
        .eq("id", party)
        .maybeSingle();
      if (r.error) fail(r.error, "تعذر تحميل مدة الدفع.");
      return r.data?.payment_due_days ?? 3;
    },
  });
}

export async function setPaymentDays(party: string, days: number) {
  const r = await supabase.rpc("supplier_set_payment_days", { _party: party, _days: days });
  if (r.error) fail(r.error, "تعذر حفظ مدة الدفع.");
}

export async function setSupplierDue(reservation: string, date: string | null, reason: string) {
  const r = await supabase.rpc("booking_set_supplier_due", {
    _reservation: reservation,
    _date: date as string,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر حفظ ميعاد الدفع.");
}
