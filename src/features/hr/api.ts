// الموارد البشرية: public.hr_* (attendance with location, sheets, leaves, employee files, settings).
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Employee, HrConfig, LeaveKind, LeaveRow, PayrollPreview, SheetRow, TodayState } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const hrKeys = {
  all: ["hr"] as const,
  today: ["hr", "today"] as const,
  sheet: (f: string, t: string, u: string) => ["hr", "sheet", f, t, u] as const,
  leaves: (s: string) => ["hr", "leaves", s] as const,
  employees: ["hr", "employees"] as const,
  config: ["hr", "config"] as const,
  payroll: (m: string) => ["hr", "payroll", m] as const,
};
const LIVE = { refetchInterval: 60_000, refetchOnWindowFocus: true, placeholderData: keepPreviousData };

export const todayQuery = queryOptions({
  queryKey: hrKeys.today,
  queryFn: async (): Promise<TodayState> => {
    const r = await supabase.rpc("hr_today");
    if (r.error) fail(r.error, "تعذر تحميل حضور اليوم.");
    return r.data as unknown as TodayState;
  },
  ...LIVE,
});

export function sheetQuery(from: string, to: string, user = "") {
  return queryOptions({
    queryKey: hrKeys.sheet(from, to, user),
    queryFn: async (): Promise<SheetRow[]> => {
      const r = await supabase.rpc("hr_sheet", { _from: from, _to: to, ...(user ? { _user: user } : {}) });
      if (r.error) fail(r.error, "تعذر تحميل ورقة الحضور.");
      return (r.data ?? []) as unknown as SheetRow[];
    },
    ...LIVE,
  });
}

export function leavesQuery(scope: "mine" | "team" | "all") {
  return queryOptions({
    queryKey: hrKeys.leaves(scope),
    queryFn: async (): Promise<LeaveRow[]> => {
      const r = await supabase.rpc("hr_leaves", { _scope: scope });
      if (r.error) fail(r.error, "تعذر تحميل الإجازات.");
      return (r.data ?? []) as unknown as LeaveRow[];
    },
    ...LIVE,
  });
}

export const employeesQuery = queryOptions({
  queryKey: hrKeys.employees,
  queryFn: async (): Promise<Employee[]> => {
    const r = await supabase.rpc("hr_employees_list");
    if (r.error) fail(r.error, "تعذر تحميل الموظفين.");
    return (r.data ?? []) as unknown as Employee[];
  },
});

export const configQuery = queryOptions({
  queryKey: hrKeys.config,
  queryFn: async (): Promise<HrConfig> => {
    const r = await supabase.rpc("hr_config");
    if (r.error) fail(r.error, "تعذر تحميل الإعدادات.");
    return r.data as unknown as HrConfig;
  },
});

export async function punch(kind: "in" | "out", pos: { lat: number; lng: number; accuracy: number }, reason = "") {
  const r = await supabase.rpc("hr_punch", { _kind: kind, _lat: pos.lat, _lng: pos.lng, _accuracy: pos.accuracy, _reason: reason });
  if (r.error) fail(r.error, "تعذر التسجيل.");
  return r.data as unknown as { kind: string; state: "inside" | "pending"; distance: number; location: string };
}
export async function decideAttendance(id: string, approve: boolean, note: string) {
  const r = await supabase.rpc("hr_attendance_decide", { _id: id, _approve: approve, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}
export async function requestLeave(kind: LeaveKind, from: string, to: string, reason: string) {
  const r = await supabase.rpc("hr_leave_request", { _kind: kind, _from: from, _to: to, _reason: reason });
  if (r.error) fail(r.error, "تعذر إرسال الطلب.");
}
export async function decideLeave(id: string, approve: boolean, note: string) {
  const r = await supabase.rpc("hr_leave_decide", { _id: id, _approve: approve, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}
export async function cancelLeave(id: string) {
  const r = await supabase.rpc("hr_leave_cancel", { _id: id });
  if (r.error) fail(r.error, "تعذر الإلغاء.");
}
export async function saveEmployee(user: string, p: Record<string, unknown>) {
  const r = await supabase.rpc("hr_employee_save", { _user: user, _p: p as never });
  if (r.error) fail(r.error, "تعذر حفظ بيانات الموظف.");
}
export async function saveConfig(args: { settings?: Record<string, unknown>; location?: Record<string, unknown>; holiday?: Record<string, unknown> }) {
  const r = await supabase.rpc("hr_config_save", {
    ...(args.settings ? { _settings: args.settings as never } : {}),
    ...(args.location ? { _location: args.location as never } : {}),
    ...(args.holiday ? { _holiday: args.holiday as never } : {}),
  });
  if (r.error) fail(r.error, "تعذر حفظ الإعدادات.");
}

/** The phone's position, as accurate as it can get. */
export function currentPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("المتصفح ده مش بيدعم تحديد الموقع"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? "اسمح للموقع من إعدادات المتصفح وجرّب تاني"
              : e.code === e.TIMEOUT
                ? "الموقع اتأخر. اطلع مكان مفتوح وجرّب تاني"
                : "تعذر تحديد موقعك. شغّل الـ GPS وجرّب تاني",
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

export function payrollPreviewQuery(month: string) {
  return queryOptions({
    queryKey: hrKeys.payroll(month),
    queryFn: async (): Promise<PayrollPreview> => {
      const r = await supabase.rpc("hr_payroll_preview", { _month: month });
      if (r.error) fail(r.error, "تعذر حساب الخصومات.");
      return r.data as unknown as PayrollPreview;
    },
    placeholderData: keepPreviousData,
  });
}
export async function applyPayroll(month: string): Promise<number> {
  const r = await supabase.rpc("hr_payroll_apply", { _month: month });
  if (r.error) fail(r.error, "تعذر التحويل للمرتبات.");
  return r.data as number;
}
