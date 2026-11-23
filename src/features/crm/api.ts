// CRM «العملاء المحتملين» — reads and writes through the public.crm_* RPCs (ops_private SECURITY DEFINER).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { CrmReport, LeadDetail, LeadsData, Outcome } from "./model";

const fail = (e: { message: string } | null, fallback: string): never => {
  throw new Error(e?.message?.replace(/^.*?:\s*/, "") || fallback);
};

export const crmKeys = {
  all: ["crm"] as const,
  list: ["crm", "list"] as const,
  lead: (id: string) => ["crm", "lead", id] as const,
  report: (from: string, to: string) => ["crm", "report", from, to] as const,
  due: ["crm", "due"] as const,
  staff: ["crm", "staff"] as const,
  person: (id: string) => ["crm", "person", id] as const,
};

export const leadsQuery = queryOptions({
  queryKey: crmKeys.list,
  queryFn: async (): Promise<LeadsData> => {
    const r = await supabase.rpc("crm_leads_list");
    if (r.error) fail(r.error, "تعذر تحميل العملاء المحتملين");
    return r.data as unknown as LeadsData;
  },
});

export const leadQuery = (id: string) =>
  queryOptions({
    queryKey: crmKeys.lead(id),
    queryFn: async (): Promise<LeadDetail> => {
      const r = await supabase.rpc("crm_lead_get", { _id: id });
      if (r.error) fail(r.error, "تعذر تحميل العميل المحتمل");
      return r.data as unknown as LeadDetail;
    },
  });

/** My follow-ups: due today, late, and the calls due within 15 minutes (for the reminder). */
export type CrmDue = {
  count: number;
  late: number;
  soon: { id: string; company: string; phone: string; next_call_at: string }[];
};

export const crmDueQuery = queryOptions({
  queryKey: crmKeys.due,
  queryFn: async (): Promise<CrmDue> => {
    const r = await supabase.rpc("crm_due");
    if (r.error) return { count: 0, late: 0, soon: [] };
    const d = (r.data ?? {}) as Partial<CrmDue>;
    return { count: Number(d.count ?? 0), late: Number(d.late ?? 0), soon: d.soon ?? [] };
  },
  staleTime: 50_000,
  refetchInterval: 60_000,
});

export const reportQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: crmKeys.report(from, to),
    queryFn: async (): Promise<CrmReport> => {
      const r = await supabase.rpc("crm_report", { _from: from, _to: to });
      if (r.error) fail(r.error, "تعذر تحميل التقارير");
      return r.data as unknown as CrmReport;
    },
  });

export async function saveLead(id: string | null, p: Record<string, unknown>) {
  const r = await supabase.rpc("crm_lead_save", { _id: id as string, _p: p as Json });
  if (r.error) fail(r.error, "تعذر الحفظ");
  return r.data as unknown as LeadDetail;
}

export async function importLeads(
  rows: Record<string, string>[],
  source: string,
  owners: string[],
) {
  const r = await supabase.rpc("crm_import", {
    _rows: rows as unknown as Json,
    _source: source,
    _owners: owners,
  });
  if (r.error) fail(r.error, "تعذر الاستيراد");
  return r.data as unknown as { added: number; skipped: number; bad: number; duplicates: string[] };
}

export async function logCall(v: {
  lead: string;
  outcome: Outcome | "note";
  note: string;
  next: string | null;
  reason: string;
  hope: boolean;
}) {
  const r = await supabase.rpc("crm_log", {
    _lead: v.lead,
    _outcome: v.outcome,
    _note: v.note,
    _next: v.next as string,
    _reason: v.reason,
    _hope: v.hope,
  });
  if (r.error) fail(r.error, "تعذر تسجيل المكالمة");
  return r.data as unknown as LeadDetail;
}

export async function assignLeads(ids: string[], to: string | null) {
  const r = await supabase.rpc("crm_assign", { _leads: ids, _to: to as string });
  if (r.error) fail(r.error, "تعذر التحويل");
  return Number(r.data ?? 0);
}

export async function convertLead(id: string, note: string) {
  const r = await supabase.rpc("crm_convert", { _lead: id, _note: note });
  if (r.error) fail(r.error, "تعذر تحويله لعميل");
  return r.data as unknown as { party_id: string; code?: string; existed: boolean };
}

// ---- «تقرير الموظف» --------------------------------------------------------------------------------------

export type StaffItem = {
  id: string;
  name: string;
  job_title: string | null;
  active: boolean;
  avatar_path: string | null;
  roles: string[];
};
export type MoneyRow = {
  currency: string;
  sold: number;
  profit: number | null;
  bookings: number;
  avg: number | null;
  paid: number;
  due: number;
};
export type StaffKindRow = {
  kind: string;
  currency: string;
  services: number;
  sold: number;
  profit: number | null;
};
export type StaffOverview = {
  period: { from: string | null; to: string | null; demo: boolean };
  /** the first day this employee has a booking or a call (what the report can show) */
  data_from: string | null;
  profile: {
    id: string;
    name: string;
    email: string | null;
    job_title: string | null;
    active: boolean;
    avatar_path: string | null;
    since: string;
    hire_date: string | null;
    employee_no: string | null;
    department: string | null;
    status: string | null;
    phone: string | null;
    manager: string | null;
    roles: string[];
  };
  crm: {
    calls: number;
    answered: number;
    interested: number;
    quotes: number;
    won: number;
    leads_added: number;
    outcomes: Record<string, number>;
    reasons: { reason: string; count: number }[];
    stages: Record<string, number>;
    due: number;
  };
  bookings: {
    /** bookings after grouping the services booked together */
    count: number;
    /** completed (status «تم») — what sales, profit and the report's bookings count */
    done: number;
    /** not completed yet and not cancelled */
    open: number;
    live: number;
    cancelled: number;
    services: number;
    services_cancelled: number;
    /** of `count`, how many are for demo customers */
    demo: number;
    customers: number;
    /** now, as the employee who follows them (owner_id) */
    following: number;
    waiting_supplier: number;
    stages: Record<string, number>;
    kinds: StaffKindRow[];
    money: MoneyRow[];
    kinds_done: StaffKindRow[];
    money_done: MoneyRow[];
    /** what customers still owe on the bookings he follows now */
    owed: { currency: string; due: number; paid: number; left: number; bookings: number }[];
  };
  months: {
    month: string;
    calls: number;
    interested: number;
    won: number;
    bookings: number;
    bookings_done: number;
    cancelled: number;
    sold: number;
    sold_done: number;
    profit: number | null;
    profit_done: number | null;
    present: number;
    late: number;
  }[];
  attendance: { days: number; late: number; late_min: number; leave_days: number };
  recent: {
    activities: {
      at: string;
      kind: string;
      outcome: string;
      note: string;
      lead: string;
      lead_id: string;
    }[];
    bookings: {
      at: string;
      id: string;
      ref: string;
      status: string;
      guest: string | null;
      customer: string | null;
      demo?: boolean;
    }[];
  };
};

export const staffListQuery = queryOptions({
  queryKey: crmKeys.staff,
  queryFn: async (): Promise<StaffItem[]> => {
    const r = await supabase.rpc("staff_list");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين");
    return (r.data ?? []) as unknown as StaffItem[];
  },
});

export const staffOverviewQuery = (
  id: string,
  from: string | null,
  to: string | null,
  demo: boolean,
) =>
  queryOptions({
    queryKey: [...crmKeys.person(id), from, to, demo],
    queryFn: async (): Promise<StaffOverview> => {
      const r = await supabase.rpc("staff_overview", {
        _user: id,
        _from: from as string,
        _to: to as string,
        _demo: demo,
      });
      if (r.error) fail(r.error, "تعذر تحميل تقرير الموظف");
      return r.data as unknown as StaffOverview;
    },
  });
