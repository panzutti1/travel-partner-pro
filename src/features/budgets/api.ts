// «الموازنات»: reads and writes (all through ops_private functions).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Budget } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nums = (xs: unknown) =>
  Array.isArray(xs) ? xs.map((v) => Number(v) || 0) : Array(12).fill(0);

export const budgetKeys = {
  all: ["budgets"] as const,
  year: (y: number) => ["budgets", y] as const,
  month: (a: string, d: string) => ["budgets", "month", a, d] as const,
};

export function budgetQuery(year: number) {
  return queryOptions({
    queryKey: budgetKeys.year(year),
    queryFn: async (): Promise<Budget> => {
      const r = await supabase.rpc("budget_get", { _year: year });
      if (r.error) fail(r.error, "تعذر تحميل الموازنة.");
      const d = r.data as unknown as Budget;
      return {
        ...d,
        accounts: (d.accounts ?? []).map((a) => ({
          ...a,
          budget: nums(a.budget),
          actual: nums(a.actual),
          last_year: nums(a.last_year),
        })),
        events: d.events ?? [],
      };
    },
  });
}

/** Budget and spending so far of one account in the month of `date` (null when it has no budget). */
export function monthCheckQuery(account: string, date: string) {
  return queryOptions({
    queryKey: budgetKeys.month(account, date.slice(0, 7)),
    queryFn: async () => {
      const r = await supabase.rpc("budget_month", { _account: account, _date: date });
      if (r.error) return null;
      const d = r.data as unknown as {
        has_budget: boolean;
        budget?: number;
        actual?: number;
        left?: number;
      };
      return d.has_budget
        ? { budget: Number(d.budget), actual: Number(d.actual), left: Number(d.left) }
        : null;
    },
    staleTime: 60_000,
  });
}

export async function saveBudget(
  year: number,
  lines: { account: string; months: number[] }[],
  notes: string | null,
) {
  const r = await supabase.rpc("budget_save", {
    _year: year,
    _lines: lines,
    _notes: notes as string,
  });
  if (r.error) fail(r.error, "تعذر حفظ الموازنة.");
  return r.data as unknown as { status: string; was_approved: boolean };
}

export async function approveBudget(year: number, note: string) {
  const r = await supabase.rpc("budget_approve", { _year: year, _note: note });
  if (r.error) fail(r.error, "تعذر اعتماد الموازنة.");
}
