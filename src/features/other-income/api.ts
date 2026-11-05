// «إيرادات أخرى»: reads and writes (all through ops_private functions).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { IncomeList } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nul = <T>(v: T | null | undefined) => (v ?? null) as unknown as T & string;

export const incomeKeys = {
  all: ["other-income"] as const,
  list: (f: string, t: string) => ["other-income", f, t] as const,
};

export function incomeQuery(from: string, to: string) {
  return queryOptions({
    queryKey: incomeKeys.list(from, to),
    queryFn: async (): Promise<IncomeList> => {
      const r = await supabase.rpc("other_income_list", {
        _from: nul(from || null),
        _to: nul(to || null),
      });
      if (r.error) fail(r.error, "تعذر تحميل الإيرادات.");
      const d = r.data as unknown as IncomeList;
      return { ...d, rows: (d.rows ?? []).map((x) => ({ ...x, amount: Number(x.amount) || 0 })) };
    },
  });
}

export async function recordIncome(a: {
  key: string;
  cash: string;
  account: string;
  costCenter: string | null;
  amount: number;
  date: string;
  payer: string;
  notes: string;
}) {
  const r = await supabase.rpc("other_income_record", {
    _key: a.key,
    _cash: a.cash,
    _account: a.account,
    _cost_center: nul(a.costCenter),
    _amount: a.amount,
    _date: a.date,
    _payer: a.payer,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الإيراد.");
  return r.data as unknown as { id: string; ref: string };
}
