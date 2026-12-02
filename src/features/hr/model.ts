// الموارد البشرية: types and small helpers. Statuses and balances are computed by the server (`public.hr_*`).
export type DayStatus = "present" | "late" | "absent" | "leave" | "weekend" | "holiday" | "pending" | "future" | "not_yet";

export const STATUS_LABEL: Record<DayStatus, string> = {
  present: "حاضر",
  late: "متأخر",
  absent: "غايب",
  leave: "إجازة",
  weekend: "راحة أسبوعية",
  holiday: "عطلة رسمية",
  pending: "مستني موافقة",
  future: "—",
  not_yet: "لسه ما سجّلش",
};
export const STATUS_TONE: Record<DayStatus, string> = {
  present: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  late: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  absent: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  leave: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  weekend: "bg-muted text-muted-foreground",
  holiday: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  pending: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  future: "bg-muted text-muted-foreground",
  not_yet: "bg-muted text-muted-foreground",
};

export type SheetRow = {
  user_id: string;
  name: string;
  job_title: string | null;
  department: string | null;
  day: string;
  status: DayStatus;
  attendance_id: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  late_min: number | null;
  early_min: number | null;
  worked_min: number | null;
  in_state: string | null;
  out_state: string | null;
  in_distance: number | null;
  out_distance: number | null;
  reason: string | null;
  leave_kind: string | null;
  /** an employee without an account: present unless marked absent (owner 2026-12-02) */
  auto?: boolean;
  mark?: "present" | "absent" | null;
  mark_note?: string | null;
  marked_by?: string | null;
  marked_at?: string | null;
  can_mark?: boolean;
};

export type TodayState = {
  today: string;
  configured: boolean;
  work_start: string;
  work_end: string;
  grace_min: number;
  on_leave: boolean;
  record: {
    id: string;
    check_in_at: string | null;
    check_out_at: string | null;
    in_state: string | null;
    out_state: string | null;
    late_min: number;
    early_min: number;
  } | null;
};

export type LeaveKind = "annual" | "casual" | "sick" | "unpaid" | "maternity" | "paternity" | "other";
export const LEAVE_LABEL: Record<LeaveKind, string> = {
  annual: "سنوية",
  casual: "عارضة",
  sick: "مرضية",
  unpaid: "بدون أجر",
  maternity: "وضع",
  paternity: "أبوة",
  other: "أخرى",
};
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "مستني الموافقة",
  approved: "موافق عليها",
  rejected: "مرفوضة",
  cancelled: "ملغية",
};
export type LeaveRow = {
  id: string;
  user_id: string;
  name: string;
  kind: LeaveKind;
  from_date: string;
  to_date: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  decision_note: string;
  decided_at: string | null;
  created_at: string;
  can_decide: boolean;
  /** asked by someone else on behalf of an employee without an account */
  on_behalf?: boolean;
  requested_by?: string | null;
};

export type Balance = {
  annual_total: number;
  annual_used: number;
  casual_total: number;
  casual_used: number;
  sick_used: number;
  unpaid_used: number;
  hire_known: boolean | null;
};

export type Employee = {
  user_id: string;
  name: string;
  email: string;
  job_title: string | null;
  avatar_path: string | null;
  is_active: boolean;
  employee_no: string | null;
  hire_date: string | null;
  manager_id: string | null;
  manager: string | null;
  department: string;
  phone: string;
  emergency_name: string;
  emergency_phone: string;
  contract_type: "permanent" | "fixed" | "probation" | "part_time";
  probation_end: string | null;
  status: "active" | "terminated";
  end_date: string | null;
  notes: string;
  balance: Balance;
  /** no account: attendance counts present unless his responsible employee marks him absent */
  no_login?: boolean;
  attendance_by?: string | null;
  attendance_by_name?: string | null;
};

/** what the responsible employee answers today (the card on «الرئيسية») */
export type MarksDue = {
  day: string;
  workday: boolean;
  staff: { user_id: string; name: string; job_title: string | null; avatar_path: string | null; status: "present" | "absent" | "leave" | null; leave_kind: string | null; answered: boolean }[];
};
export type MarkHistory = { day: string; old: string; new: string; note: string; by: string | null; at: string }[];
export const MARK_WORD: Record<string, string> = { auto: "تلقائي (حاضر)", present: "حاضر", absent: "غايب" };

/** employees without an account that this user may mark (HR / GM: all of them) */
export function markable(list: Employee[], me: string | undefined, admin: boolean): Employee[] {
  return list.filter((e) => e.no_login && e.status === "active" && e.is_active && (admin || e.attendance_by === me));
}
export const CONTRACT_LABEL: Record<Employee["contract_type"], string> = {
  permanent: "دائم",
  fixed: "محدد المدة",
  probation: "تحت الاختبار",
  part_time: "جزئي",
};

export type HrConfig = {
  settings: { work_start: string; work_end: string; grace_min: number; weekend_days: number[]; max_accuracy_m: number; payroll_days: number; absence_days: number; late_mode: "minutes" | "off" };
  locations: { id: string; name: string; lat: number; lng: number; radius_m: number; is_active: boolean }[];
  holidays: { day: string; name: string }[];
  templates?: { id: string; kind: "onboarding" | "offboarding"; title: string; auto_key: string | null; sort_no: number; is_active: boolean }[];
};

export const WEEKDAY_NAMES: [number, string][] = [
  [6, "السبت"],
  [7, "الأحد"],
  [1, "الإثنين"],
  [2, "الثلاثاء"],
  [3, "الأربعاء"],
  [4, "الخميس"],
  [5, "الجمعة"],
];

/** "09:00:00" → "09:00" */
export const hhmm = (t: string) => t.slice(0, 5);

export function timeCairo(v: string | null | undefined): string {
  if (!v) return "—";
  return new Date(v).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" });
}
export function minutesText(m: number | null | undefined): string {
  if (m == null) return "—";
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h > 0 ? `${h.toLocaleString("ar-EG")}س ${r.toLocaleString("ar-EG")}د` : `${r.toLocaleString("ar-EG")} د`;
}

export type Summary = { user_id: string; name: string; present: number; late: number; absent: number; leave: number; lateMin: number; workedMin: number };
/** Month summary per employee from the sheet rows. */
export function summarize(rows: SheetRow[]): Summary[] {
  const by = new Map<string, Summary>();
  for (const r of rows) {
    const s = by.get(r.user_id) ?? { user_id: r.user_id, name: r.name, present: 0, late: 0, absent: 0, leave: 0, lateMin: 0, workedMin: 0 };
    if (r.status === "present") s.present++;
    if (r.status === "late") {
      s.late++;
      s.lateMin += r.late_min ?? 0;
    }
    if (r.status === "absent") s.absent++;
    if (r.status === "leave") s.leave++;
    s.workedMin += r.worked_min ?? 0;
    by.set(r.user_id, s);
  }
  return [...by.values()];
}

export type PayrollPreview = {
  month: string;
  closed: boolean;
  approved: boolean;
  rows: {
    user_id: string;
    name: string;
    job_title: string | null;
    base: number;
    absent_days: number;
    unpaid_days: number;
    late_min: number;
    absence_amount: number;
    late_amount: number;
    applied: number;
  }[];
};

/* ── onboarding / offboarding ── */
export type ProcessKind = "onboarding" | "offboarding";
export const PROCESS_LABEL: Record<ProcessKind, string> = { onboarding: "استقبال موظف جديد", offboarding: "إنهاء خدمة" };
export type HrTask = { id: string; kind: ProcessKind; title: string; auto: boolean; auto_key: string | null; done: boolean; done_at: string | null; note: string };
export type ProcessRow = { user_id: string; name: string; job_title: string | null; kind: ProcessKind; total: number; done: number };

/* ── performance reviews ── */
export const REVIEW_CRITERIA: [string, string][] = [
  ["quality", "جودة الشغل"],
  ["productivity", "الإنتاجية"],
  ["teamwork", "التعاون مع الفريق"],
  ["initiative", "المبادرة"],
  ["communication", "التواصل"],
  ["discipline", "الالتزام والانضباط"],
];
export type ReviewCycle = { id: string; name: string; period_from: string; period_to: string; status: "open" | "closed" };
export type ReviewRow = {
  user_id: string; name: string; job_title: string | null; can_edit: boolean;
  review: { id: string; scores: Record<string, number>; comment: string; strengths: string; improve: string; status: "draft" | "submitted"; overall: number | null; attendance_rate: number | null; kpi_score: number | null; submitted_at: string | null } | null;
  auto: { attendance_rate: number | null; kpi_score: number | null };
};
