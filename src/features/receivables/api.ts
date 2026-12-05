// «متابعة التحصيل» / «توقع الكاش»: reads and the reminder / promise log.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { CollectionNote, Forecast, Receivable } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nul = <T>(v: T | null | undefined) => (v ?? null) as unknown as T & string;
const num = (v: unknown) => Number(v ?? 0) || 0;

export const rcvKeys = {
  all: ["rcv"] as const,
  list: ["rcv", "list"] as const,
  notes: (party: string) => ["rcv", "notes", party] as const,
  forecast: (days: number) => ["rcv", "forecast", days] as const,
};

export const receivablesQuery = queryOptions({
  queryKey: rcvKeys.list,
  queryFn: async (): Promise<Receivable[]> => {
    const r = await supabase.rpc("receivables");
    if (r.error) fail(r.error, "تعذر تحميل المستحق على العملاء.");
    return ((r.data as unknown as Receivable[] | null) ?? []).map((x) => ({
      ...x,
      due: num(x.due),
      paid: num(x.paid),
      outstanding: num(x.outstanding),
      at_supplier: num(x.at_supplier),
      days_late: x.days_late === null ? null : num(x.days_late),
    }));
  },
});

/** What the «متابعة التحصيل» board needs beside `receivables()` (owner 2026-12-05): customer types, each open
 *  booking's day and seller, confirmed collections in a period and the period before (`receivables_meta`). */
export type ReceivablesMeta = {
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  customers: { id: string; segment: string }[];
  bookings: { id: string; created_on: string; seller: string | null; seller_name: string | null }[];
  collected: { customer: string; currency: string; amount: number; prev: number }[];
};

export function receivablesMetaQuery(from: string, to: string) {
  return queryOptions({
    queryKey: [...rcvKeys.all, "meta", from, to] as const,
    queryFn: async (): Promise<ReceivablesMeta> => {
      const r = await supabase.rpc(
        "receivables_meta" as never,
        { _from: from || null, _to: to || null } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل بيانات التحصيل.");
      const d = r.data as unknown as ReceivablesMeta;
      return {
        ...d,
        customers: d.customers ?? [],
        bookings: d.bookings ?? [],
        collected: (d.collected ?? []).map((x) => ({
          ...x,
          amount: num(x.amount),
          prev: num(x.prev),
        })),
      };
    },
  });
}

export function notesQuery(party = "") {
  return queryOptions({
    queryKey: rcvKeys.notes(party),
    queryFn: async (): Promise<CollectionNote[]> => {
      const r = await supabase.rpc("collection_notes_list", { _party: nul(party || null) });
      if (r.error) fail(r.error, "تعذر تحميل سجل المتابعة.");
      return (r.data as unknown as CollectionNote[] | null) ?? [];
    },
  });
}

export function forecastQuery(days = 84) {
  return queryOptions({
    queryKey: rcvKeys.forecast(days),
    queryFn: async (): Promise<Forecast> => {
      const r = await supabase.rpc("cash_forecast", { _days: days });
      if (r.error) fail(r.error, "تعذر تحميل توقع الكاش.");
      const d = r.data as unknown as Forecast;
      return { ...d, items: (d.items ?? []).map((x) => ({ ...x, amount: num(x.amount) })) };
    },
  });
}

export async function logCollection(a: {
  party: string;
  kind: "reminder" | "promise" | "note";
  note?: string;
  promised?: string;
  amount?: number;
  currency?: string;
  refs?: string[];
}) {
  const r = await supabase.rpc("collection_log", {
    _party: a.party,
    _kind: a.kind,
    _note: a.note ?? "",
    _promised: nul(a.promised || null),
    _amount: nul(a.amount ?? null),
    _currency: nul(a.currency ?? null),
    _refs: a.refs ?? [],
  });
  if (r.error) fail(r.error, "تعذر الحفظ.");
  return r.data;
}

// ── instalments of a customer's whole debt (owner 2026-11-29) ──
export type PlanItem = {
  seq: number;
  date: string;
  amount: number;
  paid: number;
  left: number;
  state: "paid" | "partial" | "due" | "late" | "upcoming";
};
export type DebtPlan = {
  id: string;
  party_id: string;
  currency: string;
  total: number;
  paid: number;
  owed_now: number;
  note: string;
  created_at: string;
  items: PlanItem[];
};

export const debtPlansQuery = queryOptions({
  queryKey: [...rcvKeys.all, "plans"] as const,
  queryFn: async (): Promise<DebtPlan[]> => {
    const r = await supabase.rpc("customer_debt_plans" as never);
    if (r.error) fail(r.error, "تعذر تحميل الأقساط.");
    return ((r.data as unknown as DebtPlan[] | null) ?? []).map((p) => ({
      ...p,
      total: num(p.total),
      paid: num(p.paid),
      owed_now: num(p.owed_now),
      items: (p.items ?? []).map((i) => ({
        ...i,
        amount: num(i.amount),
        paid: num(i.paid),
        left: num(i.left),
      })),
    }));
  },
});

export async function setDebtPlan(
  party: string,
  currency: string,
  items: { date: string; amount: number }[],
  note: string,
) {
  const r = await supabase.rpc(
    "customer_debt_plan_set" as never,
    { _party: party, _currency: currency, _items: items, _note: note } as never,
  );
  if (r.error) fail(r.error, "تعذر حفظ الأقساط.");
}

export async function endDebtPlan(party: string, currency: string) {
  const r = await supabase.rpc(
    "customer_debt_plan_end" as never,
    { _party: party, _currency: currency } as never,
  );
  if (r.error) fail(r.error, "تعذر إلغاء التقسيط.");
}
