// «القيادة التنفيذية» reads the strategy measurement layer: public.strategy_overview (figures) and
// public.strategy_explain («إزاي اتحسب؟» records). Both are GM-only on the server (`strategy.view`); profit and
// financial parts are removed by the server for viewers without the matching rights.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { AlertBoard, AlertKind, Alerts, MyDecision } from "./alerts";
import type { ObjectiveProgress, PlanContent, PlanProgress } from "./plan";
import type { CustomerDetail, CustomersData } from "./customers";
import type { StaffData, StaffDetail } from "./staff";
import type { CompletionData } from "./completion";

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

// ── «التنبيهات والقرارات»: the eight alerts + the GM's decisions (strategy.alerts); an employee's own decisions ──
export function alertBoardQuery(asOf?: string, enabled = true) {
  return queryOptions({
    queryKey: ["strategy", "alerts", "board", asOf ?? "today"] as const,
    queryFn: async (): Promise<AlertBoard> => {
      const r = await supabase.rpc("strategy_alert_board" as never, { _to: asOf ?? null } as never);
      if (r.error) fail(r.error, "تعذر تحميل التنبيهات والقرارات.");
      return r.data as unknown as AlertBoard;
    },
    enabled,
    staleTime: 60_000,
  });
}

export async function saveDecision(d: {
  kind: AlertKind | "general";
  key: string;
  label: string;
  snapshot: unknown;
  decision: string;
  assignee: string | null;
  review_on: string;
}) {
  const r = await supabase.rpc(
    "strategy_decision_save" as never,
    {
      _kind: d.kind,
      _key: d.key,
      _label: d.label,
      _snapshot: d.snapshot ?? null,
      _decision: d.decision.trim(),
      _assignee: d.assignee,
      _review_on: d.review_on,
    } as never,
  );
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data;
}

export async function closeDecision(id: string, outcome: string, cancel = false) {
  const r = await supabase.rpc(
    "strategy_decision_close" as never,
    { _id: id, _outcome: outcome.trim(), _cancel: cancel } as never,
  );
  if (r.error) fail(r.error, cancel ? "تعذر إلغاء القرار." : "تعذر قفل القرار.");
  return r.data;
}

export const myDecisionsQuery = queryOptions({
  queryKey: ["strategy", "my-decisions"] as const,
  queryFn: async (): Promise<MyDecision[]> => {
    const r = await supabase.rpc("my_strategy_decisions" as never);
    if (r.error) fail(r.error, "تعذر تحميل المطلوب منك.");
    return (r.data as unknown as MyDecision[]) ?? [];
  },
  staleTime: 60_000,
});

// ── strategy plan «الأهداف والتوزيع» (S1, S7, T3, P2, P3, P7) ──
export type PlanVersionRow = {
  id: string;
  version: number;
  status: "draft" | "approved" | "superseded";
  updated_at: string;
  approved_at: string | null;
  approved_by: string | null;
  reason: string | null;
  objectives: number;
};
export type PlanRow = {
  id: string;
  name: string;
  from: string;
  to: string;
  created_at: string;
  versions: PlanVersionRow[] | null;
};
export type PlanVersion = {
  id: string;
  plan_id: string;
  name: string;
  from: string;
  to: string;
  version: number;
  status: PlanVersionRow["status"] | "discarded";
  content: PlanContent;
  reason: string | null;
  updated_at: string;
  months: string[];
  check: { errors: string[]; weights: number };
  can_manage: boolean;
  can_approve: boolean;
};
export type MyTargets = {
  as_of: string;
  plans: {
    plan_id: string;
    name: string;
    version: number;
    from: string;
    to: string;
    objectives: Pick<ObjectiveProgress, "metric" | "title" | "kind" | "allocations">[];
  }[];
};

export const plansQuery = queryOptions({
  queryKey: ["strategy", "plans"] as const,
  queryFn: async (): Promise<PlanRow[]> => {
    const r = await supabase.rpc("strategy_plans" as never);
    if (r.error) fail(r.error, "تعذر تحميل الخطط.");
    return (r.data ?? []) as unknown as PlanRow[];
  },
});

export function planVersionQuery(id: string | null) {
  return queryOptions({
    queryKey: ["strategy", "plan", id] as const,
    queryFn: async (): Promise<PlanVersion> => {
      const r = await supabase.rpc("strategy_plan_get" as never, { _version: id } as never);
      if (r.error) fail(r.error, "تعذر تحميل الخطة.");
      return r.data as unknown as PlanVersion;
    },
    enabled: !!id,
  });
}

export function planProgressQuery(plan: string | null, asOf: string | null, enabled = true) {
  return queryOptions({
    queryKey: ["strategy", "plan-progress", plan, asOf] as const,
    queryFn: async (): Promise<PlanProgress | null> => {
      const r = await supabase.rpc(
        "strategy_plan_progress" as never,
        { _plan: plan, _asof: asOf } as never,
      );
      if (r.error) fail(r.error, "تعذر حساب الإنجاز.");
      return (r.data ?? null) as unknown as PlanProgress | null;
    },
    enabled,
    staleTime: 60_000,
  });
}

export const myTargetsQuery = queryOptions({
  queryKey: ["strategy", "my-targets"] as const,
  queryFn: async (): Promise<MyTargets> => {
    const r = await supabase.rpc("my_strategy_targets" as never, { _asof: null } as never);
    if (r.error) fail(r.error, "تعذر تحميل أهدافك.");
    return r.data as unknown as MyTargets;
  },
  staleTime: 60_000,
});

async function call<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const r = await supabase.rpc(fn as never, args as never);
  if (r.error) fail(r.error, fallback);
  return r.data as unknown as T;
}
export const planApi = {
  create: (name: string, from: string, to: string) =>
    call<{ plan_id: string; version_id: string }>(
      "strategy_plan_create",
      { _name: name, _from: from, _to: to },
      "تعذر إنشاء الخطة.",
    ),
  save: (version: string, content: PlanContent, name: string | null) =>
    call<{ errors: string[]; weights: number }>(
      "strategy_plan_save",
      { _version: version, _content: content, _name: name },
      "تعذر حفظ الخطة.",
    ),
  approve: (version: string, reason: string | null) =>
    call<{ version: number }>(
      "strategy_plan_approve",
      { _version: version, _reason: reason },
      "تعذر اعتماد الخطة.",
    ),
  revise: (plan: string) =>
    call<{ version_id: string; existing: boolean }>(
      "strategy_plan_revise",
      { _plan: plan },
      "تعذر فتح نسخة معدّلة.",
    ),
  discard: (version: string) =>
    call<null>("strategy_plan_discard", { _version: version }, "تعذر إلغاء المسودة."),
};

// company vision / mission / values — ONE for the whole company (owner 2026-11-30), step 1 of the plan wizard
export type CompanyVision = {
  vision: string;
  mission: string;
  values: string[];
  updated_at: string | null;
  updated_by: string | null;
  can_manage: boolean;
};
export const visionQuery = queryOptions({
  queryKey: ["strategy", "vision"] as const,
  queryFn: async (): Promise<CompanyVision> => {
    const r = await supabase.rpc("strategy_vision" as never);
    if (r.error) fail(r.error, "تعذر تحميل رؤية الشركة.");
    return r.data as unknown as CompanyVision;
  },
  staleTime: 60_000,
});
export const saveVision = (vision: string, mission: string, values: string[]) =>
  call<CompanyVision>(
    "strategy_vision_save",
    { _vision: vision, _mission: mission, _values: values },
    "تعذر حفظ رؤية الشركة.",
  );

// «تحليل العملاء» (owner 2026-11-29): GM only on the server (`strategy.customers`)
export function customersQuery(from: string, to: string, enabled = true) {
  return queryOptions({
    queryKey: ["strategy", "customers", from, to] as const,
    queryFn: async (): Promise<CustomersData> => {
      const r = await supabase.rpc(
        "strategy_customers" as never,
        { _from: from, _to: to } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل تحليل العملاء.");
      return r.data as unknown as CustomersData;
    },
    enabled,
    staleTime: 60_000,
  });
}

export function customerDetailQuery(customer: string | null, from: string, to: string) {
  return queryOptions({
    queryKey: ["strategy", "customer-detail", customer, from, to] as const,
    queryFn: async (): Promise<CustomerDetail> => {
      const r = await supabase.rpc(
        "strategy_customer_detail" as never,
        { _customer: customer, _from: from, _to: to } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل تحليل العميل.");
      return r.data as unknown as CustomerDetail;
    },
    enabled: !!customer,
    staleTime: 60_000,
  });
}

// «أداء الموظفين» (owner 2026-11-29): GM only on the server (`strategy.staff`)
export function staffQuery(from: string, to: string, enabled = true) {
  return queryOptions({
    queryKey: ["strategy", "staff", from, to] as const,
    queryFn: async (): Promise<StaffData> => {
      const r = await supabase.rpc("strategy_staff" as never, { _from: from, _to: to } as never);
      if (r.error) fail(r.error, "تعذر تحميل أداء الموظفين.");
      return r.data as unknown as StaffData;
    },
    enabled,
    staleTime: 60_000,
  });
}

export function staffDetailQuery(user: string | null, from: string, to: string) {
  return queryOptions({
    queryKey: ["strategy", "staff-detail", user, from, to] as const,
    queryFn: async (): Promise<StaffDetail> => {
      const r = await supabase.rpc(
        "strategy_staff_detail" as never,
        { _user: user, _from: from, _to: to } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل تحليل الموظف.");
      return r.data as unknown as StaffDetail;
    },
    enabled: !!user,
    staleTime: 60_000,
  });
}

// «اكتمال الحجوزات» (owner 2026-11-29): GM only on the server (`strategy.completion`)
export function completionQuery() {
  return queryOptions({
    queryKey: ["strategy", "completion"] as const,
    queryFn: async (): Promise<CompletionData> => {
      const r = await supabase.rpc("strategy_completion" as never);
      if (r.error) fail(r.error, "تعذر تحميل اكتمال الحجوزات.");
      return r.data as unknown as CompletionData;
    },
    staleTime: 60_000,
  });
}
