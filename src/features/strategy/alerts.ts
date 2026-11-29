// Executive alerts (P6, owner 2026-11-28 «أبدأ فيهم») and «التنبيهات والقرارات» (owner 2026-11-29: four more alerts,
// and a decision with a responsible employee and a review date on any alert). Pure helpers: the server
// (public.strategy_alert_board / strategy_alerts, GM only) decides what is an alert; this file only words and validates.
import type { Segment } from "./api";
import { SEGMENT_LABEL } from "./model";
import { METRIC, type PlanDim, type PlanMetric } from "./plan";

export type AlertKind =
  | "stopped_customer"
  | "debt"
  | "delayed_target"
  | "falling_margin"
  | "unclosed_booking"
  | "not_executed"
  | "falling_sales"
  | "supplier_owed"
  | "cost_loss";

/** every alert, in the order the page shows them (money first) */
export const ALL_KINDS: AlertKind[] = [
  "debt",
  "not_executed",
  "unclosed_booking",
  "supplier_owed",
  "cost_loss",
  "stopped_customer",
  "falling_sales",
  "falling_margin",
  "delayed_target",
];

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

export type UnclosedAlert = {
  bk: string;
  rid: string | null;
  ref: string | null;
  customer_id: string;
  customer: string | null;
  seller: string | null;
  last_day: string;
  days: number;
  reasons: string[];
  customer_owed: number;
  supplier_payable: number;
  pending: number;
};

/** a live booking whose last day passed and that is still not recorded as executed */
export type NotExecutedAlert = {
  bk: string;
  rid: string | null;
  ref: string | null;
  customer_id: string;
  customer: string | null;
  seller_id: string | null;
  seller: string | null;
  last_day: string;
  days: number;
  /** why: stage of each service not executed (awaiting / hotel_confirmation / confirmed / checkout_missing / return_missing / no_stage) */
  stages: string[];
};

/** what is missing for a booking to count as executed */
export const STAGE_MISSING: Record<string, string> = {
  awaiting: "لسه ما اتبعتش للمورد",
  hotel_confirmation: "مستني تأكيد المورد",
  confirmed: "ما اتسجلش التسكين / التنفيذ",
  checkout_missing: "الخروج من الفندق ما اتسجلش",
  return_missing: "رحلة العودة ما اتسجلتش",
  no_stage: "مالوش متابعة",
  no_show: "اتسجل «لم يسكن»",
};

export type SupplierOwedAlert = {
  supplier_id: string;
  supplier: string;
  owed: number;
  by_currency: { currency: string; amount: number }[];
  /** currencies with no automatic rate today (left out of `owed`) */
  fx_missing?: string[];
  bookings: number;
  oldest_end: string;
  days: number;
};

export type CostLossAlert = {
  bk: string;
  rid: string | null;
  ref: string | null;
  customer_id: string;
  customer: string | null;
  seller: string | null;
  created: string;
  missing: number;
  loss: number;
  reason: "missing_cost" | "loss" | "both";
};

export type SalesAlert = {
  segment: Segment | "company";
  sales: number;
  previous: number;
  drop_pct: number;
  from: string;
  to: string;
  previous_from: string;
  previous_to: string;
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
  // the four of «التنبيهات والقرارات» (only from strategy_alert_board)
  unclosed_booking?: UnclosedAlert[];
  not_executed?: NotExecutedAlert[];
  falling_sales?: SalesAlert[];
  supplier_owed?: SupplierOwedAlert[];
  cost_loss?: CostLossAlert[];
};

export type DecisionStatus = "open" | "closed" | "cancelled";
export type Decision = {
  id: string;
  kind: AlertKind | "general";
  key: string;
  label: string;
  snapshot: Record<string, unknown> | null;
  decision: string;
  assignee_id: string | null;
  assignee: string | null;
  review_on: string;
  status: DecisionStatus;
  outcome: string | null;
  created_at: string;
  by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  /** the alert it was made on is still there (null = that alert is switched off / not active: unknown) */
  alert_active: boolean | null;
  /** open and the review date passed */
  late: boolean;
};
export type StaffPick = { id: string; name: string; job: string | null };

/** public.strategy_alert_board: the nine alerts (every item with its `key`), decisions and the staff list */
export type AlertBoard = Alerts & {
  unclosed_booking: UnclosedAlert[];
  not_executed: NotExecutedAlert[];
  falling_sales: SalesAlert[];
  supplier_owed: SupplierOwedAlert[];
  cost_loss: CostLossAlert[];
  decisions: Decision[];
  staff: StaffPick[];
  today: string;
};

/** an employee's own open decisions (public.my_strategy_decisions): no amounts */
export type DecisionTopic =
  | "collection"
  | "customer"
  | "booking"
  | "supplier"
  | "sales"
  | "target"
  | "general";
/** the employee's word for a decision (never the alert's name: no «خسارة» / «هامش») */
export const TOPIC_WORD: Record<DecisionTopic, string> = {
  collection: "متابعة تحصيل",
  customer: "متابعة عميل",
  booking: "متابعة حجز",
  supplier: "متابعة مورد",
  sales: "متابعة مبيعات",
  target: "متابعة هدف",
  general: "قرار",
};

export type MyDecision = {
  id: string;
  topic: DecisionTopic;
  label: string;
  decision: string;
  review_on: string;
  created_at: string;
  by: string | null;
  late: boolean;
};

export const ALERT_TITLE: Record<AlertKind, string> = {
  stopped_customer: "عميل شركة وقف يحجز",
  debt: "مديونية فوق الحد أو فات ميعادها",
  delayed_target: "هدف متأخر",
  falling_margin: "هامش ربح نازل",
  unclosed_booking: "حجز خلص ومش مقفول",
  not_executed: "ميعاده عدّى ولسه ما اتسجلش إنه اتنفذ",
  falling_sales: "مبيعات نازلة",
  supplier_owed: "مورد ليه عندنا فلوس كتير",
  cost_loss: "حجز من غير تكلفة أو بخسارة",
};

/** the short word for a decision's subject kind */
export const KIND_WORD: Record<AlertKind | "general", string> = {
  stopped_customer: "عميل وقف",
  debt: "مديونية",
  delayed_target: "هدف متأخر",
  falling_margin: "هامش نازل",
  unclosed_booking: "حجز مش مقفول",
  not_executed: "حجز ما اتسجلش تنفيذه",
  falling_sales: "مبيعات نازلة",
  supplier_owed: "مستحق لمورد",
  cost_loss: "تكلفة / خسارة",
  general: "قرار عام",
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
  unclosed_booking: [
    { key: "after_days", label: "نبّهني بعد آخر يوم في الخدمة بـ", unit: "يوم", min: 0 },
  ],
  not_executed: [
    { key: "after_days", label: "نبّهني بعد آخر يوم في الحجز بـ", unit: "يوم", min: 0 },
  ],
  falling_sales: [
    { key: "drop_pct", label: "المبيعات نزلت", unit: "% أو أكتر", min: 0, max: 100 },
    { key: "min_sales", label: "ومبيعات الشهر اللي فات على الأقل", unit: "جنيه", min: 0 },
  ],
  supplier_owed: [
    { key: "min_amount", label: "نبّهني من مبلغ", unit: "جنيه", min: 0 },
    { key: "after_days", label: "بعد ما الخدمة خلصت بـ", unit: "يوم", min: 0 },
  ],
  cost_loss: [
    { key: "min_loss", label: "الخسارة أكتر من", unit: "جنيه", min: 0 },
    { key: "days_back", label: "في الحجوزات اللي اتعملت في آخر", unit: "يوم", min: 1 },
  ],
};

export const ALERT_DEFAULTS: Record<AlertKind, Record<string, number>> = {
  stopped_customer: { inactive_days: 45, lookback_days: 180, min_bookings: 2 },
  debt: { grace_days: 0, min_amount: 1000 },
  delayed_target: { below_pct: 80 },
  falling_margin: { drop_points: 5, min_revenue: 50000 },
  unclosed_booking: { after_days: 7 },
  not_executed: { after_days: 1 },
  falling_sales: { drop_pct: 15, min_sales: 50000 },
  supplier_owed: { after_days: 7, min_amount: 5000 },
  cost_loss: { min_loss: 0, days_back: 90 },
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

/** the items of one alert (an alert the answer doesn't carry = none) */
export function itemsOf(a: Alerts, kind: AlertKind): Record<string, unknown>[] {
  return ((a as unknown as Record<string, unknown>)[kind] as Record<string, unknown>[]) ?? [];
}

export function alertCount(a: Alerts | undefined): number {
  if (!a) return 0;
  return ALL_KINDS.reduce((n, k) => n + itemsOf(a, k).length, 0);
}

export const LOSS_REASON: Record<CostLossAlert["reason"], string> = {
  missing_cost: "خدمة من غير تكلفة",
  loss: "اتباعت بأقل من تكلفتها",
  both: "من غير تكلفة وبخسارة",
};

// ── decisions ───────────────────────────────────────────────────────────────────────────────────────

/** the open decision on an alert item, if any */
export function openDecision(ds: Decision[], kind: AlertKind, key: string | undefined) {
  if (!key) return undefined;
  return ds.find((d) => d.status === "open" && d.kind === kind && d.key === key);
}

/** how an open decision stands: late = review date passed and the alert is still there;
 *  solved = the alert is gone (the GM closes it with the outcome); else on its way */
export function decisionTone(d: Decision): "late" | "solved" | "open" | "done" {
  if (d.status !== "open") return "done";
  if (d.kind !== "general" && d.alert_active === false) return "solved";
  if (d.late) return "late";
  return "open";
}

export function decisionCounts(ds: Decision[]) {
  const open = ds.filter((d) => d.status === "open");
  return {
    open: open.length,
    late: open.filter((d) => decisionTone(d) === "late").length,
    solved: open.filter((d) => decisionTone(d) === "solved").length,
  };
}

/** what a decision on this item is about, in words (kept with the decision) */
export function subjectLabel(kind: AlertKind, it: Record<string, unknown>): string {
  const str = (k: string) => (typeof it[k] === "string" ? (it[k] as string) : "");
  const seg = (s: string) => (s === "company" ? "الشركة كلها" : (SEGMENT_LABEL[s as Segment] ?? s));
  switch (kind) {
    case "debt":
    case "stopped_customer":
      return str("customer");
    case "supplier_owed":
      return str("supplier");
    case "falling_margin":
    case "falling_sales":
      return seg(str("segment"));
    case "unclosed_booking":
    case "not_executed":
    case "cost_loss":
      return [str("ref"), str("customer")].filter(Boolean).join(" — ");
    case "delayed_target": {
      const m = str("metric") as PlanMetric;
      const what = str("title") || METRIC[m]?.label || m;
      return `${what} — ${str("label") || "الشركة كلها"}`;
    }
  }
}

/** an ISO day + n days */
export function addDays(day: string, n: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** the decision form → an Arabic message, or null when it can be saved (the server checks again) */
export function decisionProblem(f: { decision: string; review_on: string }, today: string) {
  if (f.decision.trim().length < 3) return "اكتب القرار";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.review_on)) return "اختار موعد المراجعة";
  if (f.review_on < today) return "موعد المراجعة لازم يكون النهارده أو بعده";
  if (daysBetween(today, f.review_on) > 366) return "موعد المراجعة بعيد قوي (أكتر من سنة)";
  return null;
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
      unclosed_booking: s("unclosed_booking"),
      not_executed: s("not_executed"),
      falling_sales: s("falling_sales"),
      supplier_owed: s("supplier_owed"),
      cost_loss: s("cost_loss"),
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
