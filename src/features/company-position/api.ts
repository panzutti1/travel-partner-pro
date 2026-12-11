// «المركز المالي» (owner 2026-12-11): one read, public.company_position (general manager only on the server).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

export type PositionAssets = {
  cash: number;
  customers: number;
  customers_opening: number;
  suppliers_held: number;
  custody: number;
};
export type PositionLiabilities = {
  customers_credit: number;
  suppliers_owed: number;
  suppliers_opening: number;
  salaries: number;
  taxes: number;
  custody: number;
};
export type PositionNow = {
  day: string;
  assets: PositionAssets;
  liabilities: PositionLiabilities;
  /** supplier cost of bookings that did not start yet — shown apart, never added */
  future_supplier_cost: number;
  missing_cost_bookings: number;
};
export type PositionPoint = {
  day: string;
  assets: number;
  liabilities: number;
  net: number;
  cash: number;
};
export type ProfitDay = { day: string; profit: number; bookings: number };
export type CompanyPosition = {
  today: string;
  now: PositionNow;
  /** the insurance part of what we hold at suppliers (the rest is balance) */
  insurance: number;
  series: PositionPoint[];
  profit: ProfitDay[];
  other_currencies: string[];
  generated_at: string;
};

function fail(e: { message?: string } | null, fallback: string): never {
  const m = e?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(m) ? m : dbErrorMessage(e, fallback));
}

export function companyPositionQuery(days: number) {
  return queryOptions({
    queryKey: ["company-position", days] as const,
    queryFn: async (): Promise<CompanyPosition> => {
      const r = await supabase.rpc("company_position" as never, { _days: days } as never);
      if (r.error) fail(r.error, "تعذر تحميل المركز المالي.");
      return r.data as unknown as CompanyPosition;
    },
    placeholderData: (prev) => prev,
    // the figures follow the books: re-read every few seconds while the page is open
    refetchInterval: 8_000,
    staleTime: 4_000,
  });
}
