// «قفل السنة المالية»: reads and writes (all through ops_private functions).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { YearCheck, YearsOverview } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const num = (v: unknown) => Number(v ?? 0) || 0;

export const yearKeys = {
  all: ["year-close"] as const,
  overview: ["year-close", "overview"] as const,
  check: (y: number) => ["year-close", "check", y] as const,
};

export const yearsQuery = queryOptions({
  queryKey: yearKeys.overview,
  queryFn: async (): Promise<YearsOverview> => {
    const r = await supabase.rpc("fiscal_years_overview");
    if (r.error) fail(r.error, "تعذر تحميل السنين المالية.");
    const d = r.data as unknown as YearsOverview;
    return {
      ...d,
      years: (d.years ?? []).map(Number),
      history: (d.history ?? []).map((h) => ({
        ...h,
        profit: num(h.profit),
        warnings: h.warnings ?? [],
      })),
    };
  },
});

export function checkQuery(year: number) {
  return queryOptions({
    queryKey: yearKeys.check(year),
    queryFn: async (): Promise<YearCheck> => {
      const r = await supabase.rpc("year_close_check", { _year: year });
      if (r.error) fail(r.error, "تعذر مراجعة السنة.");
      const d = r.data as unknown as YearCheck;
      return {
        ...d,
        revenue: num(d.revenue),
        cost: num(d.cost),
        expense: num(d.expense),
        profit: num(d.profit),
        blockers: d.blockers ?? [],
        warnings: d.warnings ?? [],
      };
    },
  });
}

export async function closeYear(year: number, notes: string) {
  const r = await supabase.rpc("year_close", { _year: year, _notes: notes });
  if (r.error) fail(r.error, "تعذر قفل السنة.");
  return r.data as unknown as { id: string; profit: number };
}

export async function reopenYear(year: number, reason: string) {
  const r = await supabase.rpc("year_reopen", { _year: year, _reason: reason });
  if (r.error) fail(r.error, "تعذر فتح السنة.");
}
