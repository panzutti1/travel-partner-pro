// «المرتبات والعمولات»: reads and writes (all through ops_private functions).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { MyCommissions, PayLine, PayMonth, StaffRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const num = (v: unknown) => Number(v ?? 0) || 0;
const NUMS = [
  "base_salary",
  "allowance",
  "bonus",
  "deduction",
  "commission",
  "advance_recovery",
  "net",
] as const;

export const payrollKeys = {
  all: ["payroll"] as const,
  month: (m: string) => ["payroll", "month", m] as const,
  staff: ["payroll", "staff"] as const,
  mine: ["payroll", "mine"] as const,
};

function cleanLine(l: PayLine): PayLine {
  const x = { ...l } as PayLine & Record<string, unknown>;
  for (const k of NUMS) x[k] = num(l[k]);
  x.adjustments = (l.adjustments ?? []).map((a) => ({ ...a, amount: num(a.amount) }));
  x.commissions = (l.commissions ?? []).map((c) => ({
    ...c,
    profit: num(c.profit),
    rate_pct: num(c.rate_pct),
    fx: num(c.fx),
    amount: num(c.amount),
  }));
  x.advances = (l.advances ?? []).map((a) => ({ ...a, take: num(a.take) }));
  return x;
}

/** «2026-10» (links from the GM desk) → «2026-10-01»: payroll_month takes a date */
export const monthStart = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? `${m}-01` : m);

export function monthQuery(raw: string) {
  const month = monthStart(raw);
  return queryOptions({
    queryKey: payrollKeys.month(month),
    queryFn: async (): Promise<PayMonth> => {
      const r = await supabase.rpc("payroll_month", { _month: month });
      if (r.error) fail(r.error, "تعذر تحميل المرتبات.");
      const d = r.data as unknown as PayMonth;
      return { ...d, lines: (d.lines ?? []).map(cleanLine) };
    },
  });
}

export const staffQuery = queryOptions({
  queryKey: payrollKeys.staff,
  queryFn: async (): Promise<{ can_approve: boolean; staff: StaffRow[] }> => {
    const r = await supabase.rpc("payroll_staff");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين.");
    const d = r.data as unknown as { can_approve: boolean; staff: StaffRow[] };
    return {
      ...d,
      staff: (d.staff ?? []).map((s) => ({
        ...s,
        pay: s.pay
          ? {
              ...s.pay,
              base_salary: num(s.pay.base_salary),
              allowance: num(s.pay.allowance),
              commission_pct: num(s.pay.commission_pct),
            }
          : null,
        advances: (s.advances ?? []).map((a) => ({
          ...a,
          amount: num(a.amount),
          installment: num(a.installment),
          left: num(a.left),
        })),
      })),
    };
  },
});

export const mineQuery = queryOptions({
  queryKey: payrollKeys.mine,
  queryFn: async (): Promise<MyCommissions> => {
    const r = await supabase.rpc("my_commissions");
    if (r.error) fail(r.error, "تعذر تحميل العمولات.");
    const d = r.data as unknown as MyCommissions;
    return {
      ...d,
      bookings: (d.bookings ?? []).map((b) => ({
        ...b,
        sell: num(b.sell),
        cost: num(b.cost),
        paid: num(b.paid),
        profit: num(b.profit),
        rate_pct: num(b.rate_pct),
        expected: num(b.expected),
        commissioned: num(b.commissioned),
      })),
      payslips: (d.payslips ?? []).map((p) => {
        const x = { ...p } as typeof p & Record<string, unknown>;
        for (const k of NUMS) x[k] = num(p[k]);
        return x;
      }),
    };
  },
});

export async function approveMonth(month: string, notes: string) {
  const r = await supabase.rpc("payroll_approve", { _month: month, _notes: notes });
  if (r.error) fail(r.error, "تعذر اعتماد المرتبات.");
  return r.data;
}
export async function cancelMonth(run: string, reason: string) {
  const r = await supabase.rpc("payroll_cancel", { _run: run, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الاعتماد.");
}
export async function payLine(a: {
  key: string;
  line: string;
  cash: string;
  date: string;
  ref: string;
}) {
  const r = await supabase.rpc("payroll_pay", {
    _key: a.key,
    _line: a.line,
    _cash: a.cash,
    _date: a.date,
    _ref: a.ref,
  });
  if (r.error) fail(r.error, "تعذر صرف المرتب.");
  return r.data as unknown as { id: string; ref: string };
}
export async function giveAdvance(a: {
  key: string;
  user: string;
  amount: number;
  installment: number;
  cash: string;
  date: string;
  reason: string;
  ref: string;
}) {
  const r = await supabase.rpc("staff_advance_give", {
    _key: a.key,
    _user: a.user,
    _amount: a.amount,
    _installment: a.installment,
    _cash: a.cash,
    _date: a.date,
    _reason: a.reason,
    _ref: a.ref,
  });
  if (r.error) fail(r.error, "تعذر تسجيل السلفة.");
  return r.data as unknown as { id: string; ref: string };
}
export async function addAdjustment(a: {
  user: string;
  month: string;
  kind: string;
  amount: number;
  reason: string;
}) {
  const r = await supabase.rpc("payroll_adjust", {
    _user: a.user,
    _month: a.month,
    _kind: a.kind,
    _amount: a.amount,
    _reason: a.reason,
  });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}
export async function cancelAdjustment(id: string) {
  const r = await supabase.rpc("payroll_adjust_cancel", { _id: id });
  if (r.error) fail(r.error, "تعذر الإلغاء.");
}
export async function savePay(a: {
  user: string;
  base: number;
  allowance: number;
  pct: number;
  byKind: Record<string, number>;
  active: boolean;
  notes: string;
}) {
  const r = await supabase.rpc("staff_pay_save", {
    _user: a.user,
    _base: a.base,
    _allowance: a.allowance,
    _pct: a.pct,
    _by_kind: a.byKind,
    _active: a.active,
    _notes: a.notes,
  });
  if (r.error) fail(r.error, "تعذر حفظ المرتب.");
}
