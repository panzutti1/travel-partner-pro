// «أسعار الصرف»: rates, quotes, currency exchange between accounts, revaluation.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { FxOverview, RevalPreview } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nul = <T>(v: T | null | undefined) => (v ?? null) as unknown as T & string;
const num = (v: unknown) => Number(v ?? 0) || 0;

export const fxKeys = {
  all: ["fx"] as const,
  overview: ["fx", "overview"] as const,
  quote: (from: string, to: string) => ["fx", "quote", from, to] as const,
  reval: (on: string) => ["fx", "reval", on] as const,
};

export const overviewQuery = queryOptions({
  queryKey: fxKeys.overview,
  queryFn: async (): Promise<FxOverview> => {
    const r = await supabase.rpc("fx_overview", { _days: 60 });
    if (r.error) fail(r.error, "تعذر تحميل أسعار الصرف.");
    const d = r.data as unknown as FxOverview;
    const n = (v: unknown) => (v === null || v === undefined ? null : num(v));
    return {
      ...d,
      currencies: (d.currencies ?? []).map((c) => ({
        ...c,
        rate: n(c.rate),
        previous: n(c.previous),
      })),
      history: (d.history ?? []).map((h) => ({ ...h, rate: num(h.rate) })),
    };
  },
});

/** Units of `to` for one unit of `from` today (1 when the same). */
export function quoteQuery(from: string, to: string) {
  return queryOptions({
    queryKey: fxKeys.quote(from, to),
    queryFn: async (): Promise<number | null> => {
      if (!from || !to || from === to) return 1;
      const r = await supabase.rpc("fx_quote", { _from: from, _to: to });
      if (r.error) fail(r.error, "تعذر تحميل سعر الصرف.");
      return r.data === null ? null : num(r.data);
    },
    staleTime: 10 * 60_000,
  });
}

export async function setRate(currency: string, date: string, rate: number) {
  const r = await supabase.rpc("fx_rate_set", { _currency: currency, _date: date, _rate: rate });
  if (r.error) fail(r.error, "تعذر حفظ السعر.");
  return r.data;
}

export async function refreshRates() {
  const r = await supabase.rpc("fx_refresh");
  if (r.error) fail(r.error, "تعذر تحديث الأسعار.");
  const d = r.data as { ok?: boolean; message?: string } | null;
  if (!d?.ok) throw new Error(`مصدر الأسعار مش متاح دلوقتي${d?.message ? ` (${d.message})` : ""}`);
  return d;
}

export async function exchange(a: {
  key: string;
  from: string;
  to: string;
  amount: number;
  toAmount: number;
  date: string;
  ref: string;
  notes: string;
}) {
  const r = await supabase.rpc("fx_exchange", {
    _key: a.key,
    _from: a.from,
    _to: a.to,
    _amount: a.amount,
    _to_amount: a.toAmount,
    _date: a.date,
    _ref: a.ref,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل تحويل العملة.");
  return r.data as unknown as { id: string; ref: string };
}

export function revalQuery(on: string) {
  return queryOptions({
    queryKey: fxKeys.reval(on),
    queryFn: async (): Promise<RevalPreview> => {
      const r = await supabase.rpc("fx_revalue_preview", { _on: nul(on || null) });
      if (r.error) fail(r.error, "تعذر حساب إعادة التقييم.");
      const d = r.data as unknown as RevalPreview;
      return {
        ...d,
        rows: (d.rows ?? []).map((x) => ({
          ...x,
          balance: num(x.balance),
          base: num(x.base),
          rate: num(x.rate),
          target: num(x.target),
          diff: num(x.diff),
        })),
      };
    },
  });
}

export async function revalue(key: string, on: string) {
  const r = await supabase.rpc("fx_revalue", { _key: key, _on: on });
  if (r.error) fail(r.error, "تعذر تسجيل قيد إعادة التقييم.");
  return r.data;
}
