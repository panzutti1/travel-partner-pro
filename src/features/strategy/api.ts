// «القيادة التنفيذية» reads the strategy measurement layer: public.strategy_overview (figures) and
// public.strategy_explain («إزاي اتحسب؟» records). Both are GM-only on the server (`strategy.view`); profit and
// financial parts are removed by the server for viewers without the matching rights.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { AlertKind, Alerts } from "./alerts";

export type Segment =
  | "travel_agency"
  | "staff_travel"
  | "authority"
  | "individual"
  | "unclassified";

export type Overview = {
  from: string;
  to: string;
  as_of: string;
  data_since: string | null;
  quality: "complete" | "partial";
  source: "live" | "snapshot" | "demo";
  version?: number;
  frozen_at?: string;
  commercial_sales: number;
  supplier_confirmed_sales: number;
  sales_pending_supplier: number;
  bookings_count: number;
  services_count: number;
  sales_cancelled: number;
  cancelled_services: number;
  cancelled_without_value: number;
  new_customers: number;
  unconverted: { currency: string; amount: number }[];
  fx_missing?: { currency: string; day: string }[];
  completion: {
    bookings: number;
    ops_done: number;
    fin_settled?: number | null;
    completed?: number | null;
    open_reasons?: Record<string, number> | null;
  };
  requested_pending?: { held_sells: number; price_approvals: number; amend_approvals?: number };
  profit?: {
    profit_booking: number;
    additions_net: number;
    profit_realized: number;
    profit_expected: number;
    cost_coverage: number | null;
    missing_cost_lines: number;
    cancel_net_impact: number;
    cancel_pending: number;
    unconverted: { currency: string; amount: number }[];
  };
  finance?: {
    revenue_recognized: number;
    collections_confirmed: number;
    pending_transfer: number;
    pending_cashbox: number;
    collection_rate: { collected: number; owed_to_us: number; rate: number | null };
  };
  receivables?: {
    as_of: string;
    booking_level: number;
    paid_at_supplier_planned: number;
    fees_not_approved?: number;
    openings: number;
    additions: number;
    openings_open: number;
    additions_open: number;
    covered: number;
    adjustments_open: number;
    free_credit: number;
    whole_account: number;
    difference: number;
  };
  payables?: {
    as_of: string;
    booking_level: number;
    our_credit_on_bookings: number;
    customer_pays_supplier_planned: number;
    requests_open: number;
    incomplete_cost: number;
    mixed_customers: number;
    free_balance: number;
    insurance: number;
    refunds_due: number;
    adjustments_open: number;
    payments_pending: number;
    whole_account: number;
    difference: number;
  };
  cash?: {
    accounting: number;
    operational: number;
    pending_cashbox: number;
    confirmed: number;
    accounts: { id: string; name: string; kind: string; currency: string; confirmed: number }[];
  };
  by_segment: {
    segment: Segment;
    sales: number;
    bookings: number;
    customers: number;
    profit_booking?: number | null;
    collections?: number | null;
  }[];
  by_seller: {
    user_id: string;
    name: string | null;
    sales: number;
    bookings: number;
    new_customers: number;
    profit_booking?: number | null;
    collections?: number | null;
  }[];
  by_service: { service: string; sales: number; profit_booking?: number | null }[];
  top_customers: { id: string; name: string; segment: Segment; sales: number; bookings: number }[];
  trend: {
    month: string;
    source: string;
    sales: number;
    bookings: number;
    profit_realized?: number | null;
    revenue?: number | null;
    collections?: number | null;
  }[];
  viewer: { profit: boolean; finance: boolean; general_manager: boolean };
};

export type ExplainRow = {
  id: string;
  ref: string;
  booking?: string | null;
  day?: string | null;
  customer?: string | null;
  segment?: Segment | null;
  seller?: string | null;
  service?: string | null;
  stage?: string | null;
  currency?: string;
  amount?: number | null;
  egp?: number | null;
  sell?: number | null;
  cost?: number | null;
  due?: number | null;
  paid?: number | null;
  planned?: number | null;
  kind?: string;
  ops_done?: boolean;
  fin_settled?: boolean;
  reasons?: string[];
  note?: string | null;
};

export type Explain = {
  metric: string;
  from: string;
  to: string;
  as_of: string;
  total_rows: number;
  rows: ExplainRow[];
  computed_at: string;
};

export type ExplainFilter = {
  segment?: string;
  service?: string;
  customer?: string;
  seller?: string;
};

function fail(error: { message?: string } | null, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export const strategyKeys = { all: ["strategy"] as const };

export function overviewQuery(from: string, to: string) {
  return queryOptions({
    queryKey: ["strategy", "overview", from, to] as const,
    queryFn: async (): Promise<Overview> => {
      const r = await supabase.rpc("strategy_overview" as never, { _from: from, _to: to } as never);
      if (r.error) fail(r.error, "تعذر تحميل أرقام القيادة التنفيذية.");
      return r.data as unknown as Overview;
    },
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  });
}

export function explainQuery(
  metric: string | null,
  from: string,
  to: string,
  filter: ExplainFilter = {},
) {
  return queryOptions({
    queryKey: ["strategy", "explain", metric, from, to, filter] as const,
    queryFn: async (): Promise<Explain> => {
      const r = await supabase.rpc(
        "strategy_explain" as never,
        { _metric: metric, _from: from, _to: to, _filter: filter } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل التفاصيل.");
      return r.data as unknown as Explain;
    },
    enabled: !!metric,
    staleTime: 60_000,
  });
}

// ── executive alerts (P6): GM only (`strategy.alerts`); informational, thresholds set by the GM ──
export function alertsQuery(asOf: string, enabled = true) {
  return queryOptions({
    queryKey: ["strategy", "alerts", asOf] as const,
    queryFn: async (): Promise<Alerts> => {
      const r = await supabase.rpc("strategy_alerts" as never, { _to: asOf } as never);
      if (r.error) fail(r.error, "تعذر تحميل التنبيهات.");
      return r.data as unknown as Alerts;
    },
    enabled,
    staleTime: 60_000,
  });
}

export async function saveAlertSettings(
  kind: AlertKind,
  settings: Record<string, number>,
  enabled: boolean,
) {
  const r = await supabase.rpc(
    "strategy_alert_settings_save" as never,
    { _kind: kind, _settings: settings, _enabled: enabled } as never,
  );
  if (r.error) fail(r.error, "تعذر حفظ حدود التنبيه.");
  return r.data;
}
