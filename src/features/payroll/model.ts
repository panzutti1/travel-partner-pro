// «المرتبات والعمولات»: pure helpers (no React, no Supabase).

export type Adjustment = {
  id: string;
  kind: "bonus" | "allowance" | "deduction";
  amount: number;
  reason: string;
};
export type CommissionLine = {
  reservation_id: string;
  ref: string;
  customer: string | null;
  currency: string;
  profit: number;
  rate_pct: number;
  fx: number;
  amount: number;
  earned_on: string;
  adjustment?: boolean;
};
export type AdvanceTake = {
  id: string;
  take: number;
  amount?: number;
  given_on?: string;
  left?: number;
};
export type PayLine = {
  line_id?: string;
  user_id: string;
  name: string;
  job_title: string | null;
  avatar_path: string | null;
  is_demo: boolean;
  base_salary: number;
  allowance: number;
  bonus: number;
  deduction: number;
  commission: number;
  advance_recovery: number;
  net: number;
  paid?: boolean;
  document_ref?: string | null;
  paid_on?: string | null;
  adjustments: Adjustment[];
  commissions: CommissionLine[];
  advances: AdvanceTake[];
};
export type PayMonth = {
  month: string;
  can_approve: boolean;
  run: {
    id: string;
    status: string;
    created_at: string;
    notes: string;
    approved_by: string | null;
    entry_ref: string | null;
  } | null;
  lines: PayLine[];
};

export type StaffAdvance = {
  id: string;
  amount: number;
  installment: number;
  given_on: string;
  reason: string;
  ref: string;
  left: number;
};
export type StaffPay = {
  base_salary: number;
  allowance: number;
  commission_pct: number;
  commission_by_kind: Record<string, number>;
  is_active: boolean;
  notes: string;
};
export type StaffRow = {
  user_id: string;
  name: string;
  job_title: string | null;
  avatar_path: string | null;
  is_demo: boolean;
  is_active: boolean;
  roles: string[];
  pay: StaffPay | null;
  advances: StaffAdvance[];
};

export type MyBooking = {
  reservation_id: string;
  ref: string;
  customer: string | null;
  kind: string;
  currency: string;
  sell: number;
  cost: number;
  paid: number;
  end_date: string | null;
  profit: number;
  rate_pct: number;
  expected: number;
  earned: boolean;
  earned_on: string | null;
  missing_cost: boolean;
  cancelled: boolean;
  paid_in: string | null;
  commissioned: number;
};
export type Payslip = {
  month: string;
  base_salary: number;
  allowance: number;
  bonus: number;
  deduction: number;
  commission: number;
  advance_recovery: number;
  net: number;
  paid: boolean;
};
export type MyCommissions = {
  pay: { commission_pct: number; commission_by_kind: Record<string, number> } | null;
  bookings: MyBooking[];
  payslips: Payslip[];
};

/** Service kinds that can carry their own commission rate (keys of `staff_pay.commission_by_kind`). */
export const SERVICE_KINDS: { key: string; label: string }[] = [
  { key: "hotel", label: "فنادق" },
  { key: "flight", label: "طيران" },
  { key: "visa", label: "تأشيرات" },
  { key: "umrah", label: "عمرة" },
  { key: "hajj", label: "حج" },
  { key: "transport", label: "نقل" },
  { key: "transfer", label: "انتقالات" },
  { key: "daytrip", label: "رحلات اليوم" },
  { key: "other", label: "خدمات أخرى" },
];
export const kindLabel = (k: string) => SERVICE_KINDS.find((x) => x.key === k)?.label ?? k;

export const ADJ_LABEL: Record<Adjustment["kind"], string> = {
  bonus: "مكافأة",
  allowance: "بدل",
  deduction: "خصم",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Totals of the month for the summary cards. */
export function monthTotals(lines: readonly PayLine[]) {
  const t = {
    salaries: 0,
    extras: 0,
    commission: 0,
    deductions: 0,
    advances: 0,
    net: 0,
    paid: 0,
    unpaid: 0,
    people: 0,
  };
  for (const l of lines) {
    t.salaries += l.base_salary;
    t.extras += l.allowance + l.bonus;
    t.commission += l.commission;
    t.deductions += l.deduction;
    t.advances += l.advance_recovery;
    t.net += l.net;
    if (l.paid) t.paid += l.net;
    else t.unpaid += l.net;
    t.people += 1;
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, r2(v)])) as typeof t;
}

/** The rate an employee gets for a kind of service (its own rate, else the general one). */
export function rateFor(
  pay: Pick<StaffPay, "commission_pct" | "commission_by_kind"> | null,
  kind: string,
) {
  if (!pay) return 0;
  const own = pay.commission_by_kind?.[kind];
  return own !== undefined && own !== null ? Number(own) : Number(pay.commission_pct);
}

export type CommissionState =
  | "paid"
  | "due"
  | "waiting_payment"
  | "waiting_service"
  | "missing_cost"
  | "cancelled"
  | "no_profit";

/** Where one of my bookings stands on the way to a commission. */
export function commissionState(b: MyBooking, today: string): CommissionState {
  if (b.cancelled) return "cancelled";
  if (b.missing_cost) return "missing_cost";
  if (b.profit <= 0) return "no_profit";
  if (b.earned)
    return b.commissioned > 0 && Math.abs(b.commissioned - b.expected) < 0.01 ? "paid" : "due";
  if (b.paid < b.sell) return "waiting_payment";
  if (!b.end_date || b.end_date > today) return "waiting_service";
  return "waiting_payment";
}

export const STATE_LABEL: Record<CommissionState, string> = {
  paid: "اتصرفت",
  due: "هتنزل في المرتب الجاي",
  waiting_payment: "مستنية تحصيل باقي الحجز",
  waiting_service: "مستنية الخدمة تخلص",
  missing_cost: "مستنية تسجيل التكلفة",
  cancelled: "الحجز اتلغى",
  no_profit: "مفيش ربح",
};

/** My commission totals: already paid, due in the next payroll, and still waiting. */
export function mySummary(bookings: readonly MyBooking[], today: string) {
  let paid = 0;
  let due = 0;
  let waiting = 0;
  let waitingCount = 0;
  for (const b of bookings) {
    const s = commissionState(b, today);
    paid += b.commissioned;
    if (s === "due") due += b.expected - b.commissioned;
    if (s === "waiting_payment" || s === "waiting_service" || s === "missing_cost") {
      waiting += b.expected;
      waitingCount += 1;
    }
  }
  return { paid: r2(paid), due: r2(due), waiting: r2(waiting), waitingCount };
}
