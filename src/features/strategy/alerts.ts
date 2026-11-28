// Executive alerts (P6, owner 2026-11-28 «أبدأ فيهم»): pure helpers for «تنبيهات تنفيذية» on /executive.
// The server (public.strategy_alerts, GM only) decides what is an alert; this file only words and validates.
import type { Segment } from "./api";
import type { PlanDim, PlanMetric } from "./plan";

export type AlertKind = "stopped_customer" | "debt" | "delayed_target" | "falling_margin";

export type StoppedAlert = {
  customer_id: string;
  customer: string;
  segment: Segment;
  last_booking: string;
  days: number;
  bookings: number;
  sales: number | null;
};

export type DebtAlert = {
  customer_id: string;
  customer: string;
  segment: Segment;
  mode: "cash" | "credit";
  credit_limit: number | null;
  owed: number | null;
  /** part of `owed` that is the opening balance / additions still unpaid */
  opening_owed?: number;
  overdue: number;
  oldest_due: string | null;
  overdue_bookings: number;
  over_limit: boolean;
  reason: "over_limit" | "overdue" | "over_limit_and_overdue";
};

export type MarginAlert = {
  segment: Segment | "company";
  margin: number;
  previous: number;
  drop: number;
  revenue: number;
  previous_revenue: number;
  from: string;
  to: string;
  previous_from: string;
  previous_to: string;
};

export type TargetAlert = {
  plan_id: string;
  plan: string;
  metric: PlanMetric;
  title: string | null;
  dim: PlanDim | null;
  ref: string | null;
  label: string | null;
  target_cum: number | null;
  actual: number | null;
  pct: number;
};

export type AlertSetting = {
  settings: Record<string, number>;
  enabled: boolean;
  updated_at?: string;
  by?: string | null;
};

export type Alerts = {
  as_of: string;
  computed_at: string;
  settings: Partial<Record<AlertKind, AlertSetting>>;
  stopped_customer: StoppedAlert[];
  debt: DebtAlert[];
  delayed_target: TargetAlert[];
  delayed_target_active: boolean;
  falling_margin: MarginAlert[];
};

export const ALERT_TITLE: Record<AlertKind, string> = {
  stopped_customer: "عميل شركة وقف يحجز",
  debt: "مديونية فوق الحد أو فات ميعادها",
  delayed_target: "هدف متأخر",
  falling_margin: "هامش ربح نازل",
};

export type SettingField = { key: string; label: string; unit: string; min: number; max?: number };

// what the GM can set per alert, with the server's defaults (strat_alert_settings)
export const ALERT_FIELDS: Record<AlertKind, SettingField[]> = {
  stopped_customer: [
    { key: "inactive_days", label: "مابقاش يحجز من", unit: "يوم", min: 1 },
    { key: "min_bookings", label: "وكان حاجز على الأقل", unit: "حجز", min: 0 },
    { key: "lookback_days", label: "في آخر", unit: "يوم قبل آخر حجز", min: 1 },
  ],
  debt: [
    { key: "min_amount", label: "متنبهنيش على أقل من", unit: "جنيه", min: 0 },
    { key: "grace_days", label: "سماح بعد ميعاد السداد", unit: "يوم", min: 0 },
  ],
  delayed_target: [
    { key: "below_pct", label: "نبّهني لو الإنجاز أقل من", unit: "%", min: 0, max: 100 },
  ],
  falling_margin: [
    { key: "drop_points", label: "الهامش نزل", unit: "نقطة أو أكتر", min: 0 },
    { key: "min_revenue", label: "والإيراد في كل فترة على الأقل", unit: "جنيه", min: 0 },
  ],
};

export const ALERT_DEFAULTS: Record<AlertKind, Record<string, number>> = {
  stopped_customer: { inactive_days: 45, lookback_days: 180, min_bookings: 2 },
  debt: { grace_days: 0, min_amount: 1000 },
  delayed_target: { below_pct: 80 },
  falling_margin: { drop_points: 5, min_revenue: 50000 },
};

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** A typed threshold → number, or an Arabic message. Arabic digits and thousands separators are fine. */
export function readSetting(raw: string, f: SettingField): number | string {
  const s = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[,،٬\s]/g, "")
    .replace("٫", ".");
  if (!s) return `اكتب «${f.label}»`;
  const n = Number(s);
  if (!Number.isFinite(n)) return `«${f.label}» لازم يكون رقم`;
  if (n < f.min) return `«${f.label}» أقل حاجة ${f.min}`;
  if (f.max !== undefined && n > f.max) return `«${f.label}» أكتر حاجة ${f.max}`;
  return n;
}

export function alertCount(a: Alerts | undefined): number {
  if (!a) return 0;
  return (
    a.stopped_customer.length + a.debt.length + a.delayed_target.length + a.falling_margin.length
  );
}

export const DEBT_REASON: Record<DebtAlert["reason"], string> = {
  over_limit: "فوق حد الائتمان",
  overdue: "فات ميعاد السداد",
  over_limit_and_overdue: "فوق الحد وفات ميعاده",
};

/** Whole days between two ISO days (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function demoAlerts(): Alerts {
  const s = (k: AlertKind): AlertSetting => ({ settings: ALERT_DEFAULTS[k], enabled: true });
  return {
    as_of: "2026-11-28",
    computed_at: "2026-11-28T10:00:00Z",
    settings: {
      stopped_customer: s("stopped_customer"),
      debt: s("debt"),
      delayed_target: s("delayed_target"),
      falling_margin: s("falling_margin"),
    },
    stopped_customer: [
      {
        customer_id: "demo-1",
        customer: "شركة الأفق للسياحة (تجريبي)",
        segment: "travel_agency",
        last_booking: "2026-09-20",
        days: 69,
        bookings: 7,
        sales: 412000,
      },
    ],
    debt: [
      {
        customer_id: "demo-2",
        customer: "شركة الدلتا للبترول (تجريبي)",
        segment: "staff_travel",
        mode: "credit",
        credit_limit: 150000,
        owed: 186500,
        overdue: 42000,
        oldest_due: "2026-11-15",
        overdue_bookings: 2,
        over_limit: true,
        reason: "over_limit_and_overdue",
      },
    ],
    delayed_target: [],
    delayed_target_active: false,
    falling_margin: [
      {
        segment: "individual",
        margin: 8.4,
        previous: 14.1,
        drop: 5.7,
        revenue: 96000,
        previous_revenue: 120000,
        from: "2026-11-01",
        to: "2026-11-28",
        previous_from: "2026-10-01",
        previous_to: "2026-10-28",
      },
    ],
  };
}
