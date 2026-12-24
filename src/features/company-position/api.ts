// «المركز المالي» (owner 2026-12-11): one read, public.company_position (general manager only on the server).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { dropResidue } from "./model";

export type PositionAssets = {
  cash: number;
  customers: number;
  customers_opening: number;
  suppliers_held: number;
  custody: number;
};
export type PositionLiabilities = {
  customers_credit: number;
  /** customers' money on bookings that did not start yet (a liability) */
  customers_prepaid: number;
  suppliers_owed: number;
  suppliers_opening: number;
  salaries: number;
  taxes: number;
  custody: number;
  /** what the company owes the partner (عاطف); absent before migration company_position_partner_loan */
  partner_loan?: number;
};
export type PositionNow = {
  day: string;
  assets: PositionAssets;
  liabilities: PositionLiabilities;
  /** supplier cost of bookings that did not start yet — shown apart, never added */
  future_supplier_cost: number;
  missing_cost_bookings: number;
  /** what we hold at suppliers, split (from the supplier page's rule) */
  suppliers_split?: { insurance: number; free: number; advance: number };
};
export type PositionPoint = {
  day: string;
  assets: number;
  liabilities: number;
  net: number;
  cash: number;
  /** after migration 20261215012303_company_position_history_netting: past days come netted (assets / liabilities minus
   *  `offset`), today's point has `offset` null and the page nets it itself */
  offset?: number | null;
  gross_assets?: number;
  gross_liabilities?: number;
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
    // the figures follow the books, but one read costs ~8 s of database time (every past day rebuilt with the cards'
    // rules) — re-reading every 8 s kept a database core busy per open tab and slowed the whole system (2026-12-15).
    // Every 2 minutes while the tab is visible; «تحديث» re-reads at once.
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    staleTime: 60_000,
  });
}

export type CustomerRow = {
  id: string;
  name: string;
  debt: number;
  /** free credit + prepaid */
  credit: number;
  /** the part of `credit` paid on bookings that did not start yet */
  prepaid: number;
  net: number;
  /** parts of `debt` (migration 20261214235820): remaining on started bookings / opening balances and additions */
  bk?: number;
  opening?: number;
  /** the free part of `credit` (credit − prepaid) */
  free?: number;
};
export type SupplierRow = {
  id: string;
  name: string;
  owed: number;
  held: number;
  insurance: number;
  balance: number;
  /** the part of `balance` paid on bookings that did not start yet */
  advance?: number;
  net: number;
};
export type PositionParties = { today: string; customers: CustomerRow[]; suppliers: SupplierRow[] };

/** one line per customer / supplier (EGP, today); the rows add up to the boxes of the page */
export function companyPositionPartiesQuery(enabled: boolean) {
  return queryOptions({
    queryKey: ["company-position", "parties"] as const,
    enabled,
    queryFn: async (): Promise<PositionParties> => {
      const r = await supabase.rpc("company_position_parties" as never);
      if (r.error) fail(r.error, "تعذر تحميل جدول الأطراف.");
      const d = r.data as unknown as PositionParties;
      const n = (v: unknown) => Number(v ?? 0);
      return {
        today: d.today,
        // rows made only of rounding residues (< 1 EGP) show as zero — report only (`dropResidue`)
        customers: (d.customers ?? []).map((x) =>
          dropResidue({
            ...x,
            debt: n(x.debt),
            credit: n(x.credit),
            prepaid: n(x.prepaid),
            net: n(x.net),
            ...(x.bk == null ? {} : { bk: n(x.bk) }),
            ...(x.opening == null ? {} : { opening: n(x.opening) }),
            ...(x.free == null ? {} : { free: n(x.free) }),
          }),
        ),
        suppliers: (d.suppliers ?? []).map((x) =>
          dropResidue({
            ...x,
            owed: n(x.owed),
            held: n(x.held),
            insurance: n(x.insurance),
            balance: n(x.balance),
            ...(x.advance == null ? {} : { advance: n(x.advance) }),
            net: n(x.net),
          }),
        ),
      };
    },
    placeholderData: (prev) => prev,
    // ~2.3 s per read: every 2 minutes, not every 15 s (2026-12-15, see above)
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    staleTime: 60_000,
  });
}
