// Pure helpers of «القيادة التنفيذية»: periods, labels, the «إزاي اتحسب؟» definitions, shares, achievement and
// the owner's demo dataset (specification «Executive Leadership Dashboard» §15 — shown only when «بيانات تجريبية»
// is switched on, always marked).
import type { ExplainRow, Overview, Segment } from "./api";

export type PeriodKind = "month" | "quarter" | "year" | "custom";
export type Period = { kind: PeriodKind; from: string; to: string };

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** today in Cairo as yyyy-mm-dd */
export function cairoToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
}

/** The period containing `anchor` (yyyy-mm-dd). `to` is the period's end; the page measures up to today. */
export function periodRange(kind: Exclude<PeriodKind, "custom">, anchor: string): Period {
  const [y = 2026, m = 1] = anchor.split("-").map(Number);
  if (kind === "month")
    return { kind, from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  if (kind === "quarter") {
    const q0 = Math.floor((m - 1) / 3) * 3;
    return { kind, from: iso(new Date(y, q0, 1)), to: iso(new Date(y, q0 + 3, 0)) };
  }
  return { kind, from: `${y}-01-01`, to: `${y}-12-31` };
}

/** the «حتى تاريخ» actually measured: the period end, never after today */
export function asOfDate(p: Period, today: string): string {
  return p.to < today ? p.to : today;
}

export const SEGMENT_LABEL: Record<Segment, string> = {
  travel_agency: "شركات سياحة (B2B)",
  staff_travel: "شركات لموظفيها",
  authority: "هيئات",
  individual: "أفراد",
  unclassified: "شركات لسه ماتصنّفتش",
};

export const SERVICE_LABEL: Record<string, string> = {
  hotel: "فنادق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرات",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلات اليوم",
  other: "خدمات تانية",
};
export const serviceLabel = (s: string) => SERVICE_LABEL[s] ?? s;

/** why a booking is not «مكتمل مالياً» yet (strat_private.booking_completion.open_reasons) */
export const REASON_LABEL: Record<string, string> = {
  customer_balance: "العميل لسه عليه فلوس",
  pending_check: "فلوس مستنية تأكيد الحسابات أو الخزنة",
  supplier_balance: "حساب المورد على الحجز مش مقفول",
  supplier_not_sent: "خدمة لسه ماتبعتتش للمورد",
  incomplete_cost: "تكلفة ناقصة",
  mixed_customers: "أكتر من عميل على نفس الحجز",
  cancellation_pending: "إلغاء مستني قرار",
  request_open: "طلب تحويل مفتوح",
  supplier_refund_due: "فلوس راجعة من المورد",
  cancelled: "الحجز اتلغى",
};

export const STAGE_LABEL: Record<string, string> = {
  awaiting: "لسه ماتبعتش للمورد",
  hotel_confirmation: "مستني المورد",
  confirmed: "مؤكد من المورد",
  checked_in: "اتنفذ",
  cancelled: "ملغي",
};

/** «إزاي اتحسب؟»: one entry per figure — what it means, how it is computed and where it comes from.
 *  `metric` = the key of public.strategy_explain that lists its records (null = a ratio of other figures). */
export type MetricDef = {
  title: string;
  formula: string;
  sources: string[];
  metric: string | null;
  date: string;
};

export const METRICS: Record<string, MetricDef> = {
  commercial_sales: {
    title: "المبيعات التجارية",
    formula:
      "مجموع سعر البيع لكل خدمة مش ملغية، اتعمل حجزها في الفترة، في كل المراحل (مؤكد من المورد + مستني المورد).",
    sources: ["الخدمات المحجوزة (reservation_line_totals)", "مرحلة الحجز (hotel_bookings)"],
    metric: "sales",
    date: "يوم إنشاء الحجز (توقيت القاهرة)",
  },
  supplier_confirmed_sales: {
    title: "مبيعات مؤكدة من المورد",
    formula: "جزء من المبيعات التجارية: الخدمات اللي المورد أكدها أو اتنفذت.",
    sources: ["الخدمات المحجوزة", "مرحلة الحجز = مؤكد / اتنفذ"],
    metric: "sales_confirmed",
    date: "يوم إنشاء الحجز",
  },
  sales_pending_supplier: {
    title: "مستني تأكيد المورد",
    formula:
      "جزء من المبيعات التجارية: الخدمات اللي لسه المورد ماأكدهاش. المؤكد + المستني = المبيعات التجارية.",
    sources: ["الخدمات المحجوزة", "مرحلة الحجز = لسه ماتبعتش / مستني المورد"],
    metric: "sales_pending",
    date: "يوم إنشاء الحجز",
  },
  sales_cancelled: {
    title: "قيمة الملغي",
    formula:
      "قيمة الخدمات اللي اتحجزت في الفترة واتلغت، بسعرها قبل الإلغاء. رقم لوحده، مش جزء من المبيعات.",
    sources: ["تسويات الإلغاء (cancellation_settlements)"],
    metric: "sales_cancelled",
    date: "يوم إنشاء الحجز",
  },
  bookings_count: {
    title: "عدد الحجوزات",
    formula: "الحجز الواحد بكل خدماته يتعد مرة واحدة، لو فيه خدمة واحدة على الأقل مش ملغية.",
    sources: ["الحجوزات (reservations.group_id)"],
    metric: "sales",
    date: "يوم إنشاء أول خدمة في الحجز",
  },
  avg_booking: {
    title: "متوسط قيمة الحجز",
    formula: "المبيعات التجارية ÷ عدد الحجوزات.",
    sources: ["المبيعات التجارية", "عدد الحجوزات"],
    metric: "sales",
    date: "يوم إنشاء الحجز",
  },
  profit_realized: {
    title: "مجمل الربح المحقق",
    formula:
      "(سعر البيع − التكلفة) لكل خدمة بدأت في الفترة، + صافي الإضافات على العملاء والموردين في الفترة. الخدمة اللي تكلفتها ناقصة مش محسوبة وبتتعلّم.",
    sources: ["الخدمات المحجوزة", "يوم بداية الخدمة (line_sdate)", "الإضافات (party_adjustments)"],
    metric: "profit_realized",
    date: "يوم بداية الخدمة",
  },
  margin: {
    title: "هامش الربح المحقق",
    formula: "مجمل الربح المحقق ÷ الإيراد المعترف به (بيع الخدمات اللي بدأت في الفترة).",
    sources: ["مجمل الربح المحقق", "الإيراد المعترف به"],
    metric: "revenue",
    date: "يوم بداية الخدمة",
  },
  profit_expected: {
    title: "مجمل الربح المتوقع",
    formula:
      "(البيع − التكلفة) للخدمات اللي هتبدأ بعد «حتى تاريخ» وجوه الفترة. مش داخل في الإنجاز.",
    sources: ["الخدمات المحجوزة", "يوم بداية الخدمة"],
    metric: "profit_expected",
    date: "يوم بداية الخدمة",
  },
  cost_coverage: {
    title: "تغطية التكلفة",
    formula: "بيع الخدمات اللي تكلفتها متسجلة ÷ بيع كل الخدمات (المحقق + المتوقع).",
    sources: ["الخدمات المحجوزة"],
    metric: "profit_realized",
    date: "يوم بداية الخدمة",
  },
  cancel_net_impact: {
    title: "صافي أثر الإلغاء المعتمد",
    formula: "رسوم الإلغاء على العميل − رسوم المورد، للإلغاءات اللي اتقفلت «تمام» في الفترة بس.",
    sources: ["تسويات الإلغاء المعتمدة"],
    metric: null,
    date: "يوم قرار الإلغاء",
  },
  collections_confirmed: {
    title: "التحصيل المؤكد",
    formula:
      "فلوس العملاء اللي دخلت وعلى حجوزات: التحويل بعد ما الحسابات تأكده، والنقدية بعد ما أمين الخزنة يأكدها. اللي بيتدفع للفندق أو المورد مباشرة مش تحصيل لينا.",
    sources: ["سندات القبض (fin_documents)", "تأكيد التحويلات والخزنة (fin_transfer_checks)"],
    metric: "collections",
    date: "يوم التأكيد",
  },
  pending_transfer: {
    title: "تحويلات مستنية تأكيد",
    formula: "تحويلات العملاء اللي الحسابات لسه ماأكدتهاش. مش محسوبة في التحصيل.",
    sources: ["تأكيد التحويلات"],
    metric: "pending_transfer",
    date: "دلوقتي",
  },
  pending_cashbox: {
    title: "نقدية مستنية تأكيد الخزنة",
    formula:
      "فلوس اتحصلت نقدي وأمين الخزنة لسه ماأكدهاش. مش محسوبة في التحصيل ولا السيولة المؤكدة.",
    sources: ["تأكيد الخزنة"],
    metric: "pending_cashbox",
    date: "دلوقتي",
  },
  paid_at_supplier_planned: {
    title: "بيتدفع عند مقدم الخدمة",
    formula:
      "الجزء المتفق إن العميل يدفعه للفندق أو المورد مباشرة ولسه ماتسجلش. مش علينا ولا لينا.",
    sources: ["خطة الدفع (reservation_payment_plans)"],
    metric: "receivables",
    date: "دلوقتي",
  },
  receivables: {
    title: "مستحق على العملاء (الحجوزات)",
    formula:
      "لكل حجز: المستحق − المدفوع المؤكد − اللي بيتدفع عند مقدم الخدمة. رسوم الإلغاء اللي لسه ماتعتمدتش مش داخلة.",
    sources: ["الخدمات المحجوزة", "التخصيصات المؤكدة"],
    metric: "receivables",
    date: "دلوقتي",
  },
  adjustments_open: {
    title: "أرصدة افتتاحية وإضافات مفتوحة",
    formula: "الأرصدة الافتتاحية والإضافات على العملاء، ناقص اللي اتغطى من رصيد العميل.",
    sources: ["الأرصدة الافتتاحية والإضافات (party_adjustments)"],
    metric: null,
    date: "دلوقتي",
  },
  whole_account: {
    title: "إجمالي حساب العملاء",
    formula: "مستحق الحجوزات + الافتتاحي والإضافات المفتوحة − رصيد العملاء اللي لسه ماتخصمش.",
    sources: ["حسابات العملاء"],
    metric: null,
    date: "دلوقتي",
  },
  difference: {
    title: "الفرق عن مستحق الحجوزات",
    formula: "إجمالي الحساب − مستحق الحجوزات.",
    sources: ["حسابات العملاء"],
    metric: null,
    date: "دلوقتي",
  },
  payables: {
    title: "مستحق للموردين",
    formula:
      "لكل حجز ومورد: التكلفة − اللي دفعناه − اللي العميل دفعه للمورد مباشرة − المقاصة − الجزء المتفق إن العميل يدفعه للمورد.",
    sources: ["تسوية المورد على الحجز (group_settle_core)"],
    metric: "payables",
    date: "دلوقتي",
  },
  free_balance: {
    title: "رصيدنا عند الموردين",
    formula:
      "فلوس دفعناها للموردين ومش متخصصة لحجز، ناقص اللي غطى أرصدة افتتاحية. الجديات الراجعة جزء منه.",
    sources: ["أرصدة الموردين (sup_pools)"],
    metric: null,
    date: "دلوقتي",
  },
  insurance: {
    title: "تأمين عند الموردين",
    formula: "مبالغ تأمين مدفوعة للموردين. منفصلة ومش داخلة في أي صافي.",
    sources: ["أرصدة الموردين"],
    metric: null,
    date: "دلوقتي",
  },
  cash_confirmed: {
    title: "السيولة المؤكدة",
    formula:
      "رصيد الخزن والبنوك ناقص التحويلات اللي مستنية تأكيد وناقص النقدية اللي مستنية تأكيد أمين الخزنة.",
    sources: ["الخزن والبنوك (cash_accounts)", "حركات الخزنة"],
    metric: "cash",
    date: "دلوقتي",
  },
  collection_rate: {
    title: "نسبة التحصيل",
    formula:
      "التحصيل المؤكد على حجوزات الفترة ÷ اللي العميل مدينلنا بيه فيها (المستحق − اللي بيدفعه للمورد مباشرة).",
    sources: ["التحصيل المؤكد", "الخدمات المحجوزة"],
    metric: "collections",
    date: "حجوزات الفترة",
  },
  ops_done: {
    title: "مكتمل تشغيلياً",
    formula: "كل خدمات الحجز اتنفذت فعلاً: الفندق خرج، الرحلة رجعت، الخدمة اتعملت.",
    sources: ["مرحلة الحجز", "الخروج والعودة الفعلية"],
    metric: "completion",
    date: "حجوزات الفترة (يوم الإنشاء)",
  },
  fin_settled: {
    title: "مكتمل مالياً",
    formula:
      "العميل دفع كل اللي عليه بفلوس مؤكدة، وحساب كل مورد على الحجز مقفول، ومفيش إلغاء أو تحويل أو فلوس راجعة معلقة.",
    sources: ["التخصيصات المؤكدة", "تسوية المورد", "الإلغاء وطلبات التحويل"],
    metric: "completion",
    date: "حجوزات الفترة",
  },
  completed: {
    title: "مكتمل ومسوّى",
    formula: "الحجز مكتمل تشغيلياً ومكتمل مالياً في نفس الوقت.",
    sources: ["مكتمل تشغيلياً", "مكتمل مالياً"],
    metric: "completion",
    date: "حجوزات الفترة",
  },
};

/** part ÷ whole as a percent with one decimal; null when the whole is 0 (never a fabricated 0%) */
export function share(
  part: number | null | undefined,
  whole: number | null | undefined,
): number | null {
  if (part == null || !whole) return null;
  return Math.round((1000 * part) / whole) / 10;
}

export function fmtMoney(v: number | null | undefined, currency = "EGP"): string {
  if (v == null) return "—";
  const n = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.abs(v));
  return `${v < 0 ? "−" : ""}${currency} ${n}`;
}

export function fmtCompact(v: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    v,
  );
}

export function fmtPct(v: number | null | undefined): string {
  return v == null ? "—" : `${v}%`;
}

/** daily cumulative sales from the sales records, with the target line when there is one */
export function cumulative(
  rows: Pick<ExplainRow, "day" | "egp">[],
  from: string,
  until: string,
  target: number | null = null,
  periodEnd: string = until,
): { day: string; actual: number | null; target: number | null }[] {
  const byDay = new Map<string, number>();
  for (const r of rows) if (r.day) byDay.set(r.day, (byDay.get(r.day) ?? 0) + (r.egp ?? 0));
  const out: { day: string; actual: number | null; target: number | null }[] = [];
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${periodEnd}T00:00:00`);
  const total = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  let sum = 0;
  for (let i = 0; i < total; i++) {
    const day = iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    sum += byDay.get(day) ?? 0;
    out.push({
      day,
      actual: day <= until ? sum : null,
      target: target == null ? null : Math.round((target * (i + 1)) / total),
    });
  }
  return out;
}

/** T3 / J3: weighted achievement of measured goals (each capped at 100%), coverage by weights, status */
export type Goal = {
  name: string;
  owner: string;
  weight: number;
  target: number | null;
  actual: number | null;
  unit: "money" | "count";
};
export function achievement(goals: Goal[]): {
  achievement: number | null;
  coverage: number;
  status: "on_track" | "at_risk" | "behind" | "insufficient";
  over: { name: string; pct: number }[];
} {
  const all = goals.reduce((s, g) => s + g.weight, 0);
  const measured = goals.filter((g) => g.target && g.actual != null);
  const w = measured.reduce((s, g) => s + g.weight, 0);
  const pct = (g: Goal) => (100 * (g.actual ?? 0)) / (g.target as number);
  const ach = w
    ? Math.round((10 * measured.reduce((s, g) => s + g.weight * Math.min(pct(g), 100), 0)) / w) / 10
    : null;
  const coverage = all ? Math.round((1000 * w) / all) / 10 : 0;
  const status =
    coverage < 70 || ach == null
      ? "insufficient"
      : ach >= 95
        ? "on_track"
        : ach >= 80
          ? "at_risk"
          : "behind";
  return {
    achievement: ach,
    coverage,
    status,
    over: measured
      .filter((g) => pct(g) > 100)
      .map((g) => ({ name: g.name, pct: Math.round(pct(g)) })),
  };
}

export const STATUS_LABEL = {
  on_track: "على المسار",
  at_risk: "مهدد",
  behind: "متأخر",
  insufficient: "قياس غير كافٍ",
} as const;

// ── the owner's demo dataset (specification §15), November 2026, as of 28 November ───────────────────
export const DEMO_GOALS: Goal[] = [
  {
    name: "المبيعات",
    owner: "الشركة",
    weight: 45,
    target: 900_000,
    actual: 864_000,
    unit: "money",
  },
  {
    name: "مجمل الربح المحقق",
    owner: "الشركة",
    weight: 25,
    target: 120_000,
    actual: 98_400,
    unit: "money",
  },
  {
    name: "التحصيل المؤكد",
    owner: "الحسابات",
    weight: 20,
    target: 680_000,
    actual: 612_000,
    unit: "money",
  },
  { name: "عملاء جدد", owner: "المبيعات", weight: 10, target: 8, actual: 10, unit: "count" },
];

export function demoOverview(): Overview {
  const sales = 864_000;
  const seg = (segment: Segment, p: number, bookings: number, customers: number) => ({
    segment,
    sales: Math.round(sales * p),
    bookings,
    customers,
    profit_booking: null,
    collections: null,
  });
  return {
    from: "2026-11-01",
    to: "2026-11-30",
    as_of: "2026-11-28",
    data_since: "2026-11-01",
    quality: "complete",
    source: "demo",
    commercial_sales: sales,
    supplier_confirmed_sales: 720_000,
    sales_pending_supplier: 144_000,
    bookings_count: 48,
    services_count: 61,
    sales_cancelled: 36_000,
    cancelled_services: 3,
    cancelled_without_value: 0,
    new_customers: 10,
    unconverted: [],
    completion: { bookings: 48, ops_done: 14, fin_settled: 11, completed: 8, open_reasons: {} },
    requested_pending: { held_sells: 1, price_approvals: 2 },
    profit: {
      profit_booking: 98_400,
      additions_net: 0,
      profit_realized: 98_400,
      profit_expected: 45_600,
      cost_coverage: 92,
      missing_cost_lines: 2,
      cancel_net_impact: -4_800,
      cancel_pending: 1,
      unconverted: [],
    },
    finance: {
      revenue_recognized: 656_000,
      collections_confirmed: 612_000,
      pending_transfer: 42_000,
      pending_cashbox: 18_000,
      collection_rate: { collected: 612_000, owed_to_us: 792_000, rate: 77.3 },
    },
    receivables: {
      as_of: "2026-11-28",
      booking_level: 180_000,
      paid_at_supplier_planned: 72_000,
      fees_not_approved: 0,
      openings: 32_000,
      additions: 0,
      openings_open: 32_000,
      additions_open: 0,
      covered: 0,
      adjustments_open: 32_000,
      free_credit: 0,
      whole_account: 212_000,
      difference: 32_000,
    },
    payables: {
      as_of: "2026-11-28",
      booking_level: 156_000,
      our_credit_on_bookings: 0,
      customer_pays_supplier_planned: 72_000,
      requests_open: 0,
      incomplete_cost: 0,
      mixed_customers: 0,
      free_balance: 48_000,
      insurance: 25_000,
      refunds_due: 12_000,
      adjustments_open: 0,
      payments_pending: 0,
      whole_account: 108_000,
      difference: -48_000,
    },
    cash: {
      accounting: 346_000,
      operational: 304_000,
      pending_cashbox: 18_000,
      confirmed: 286_000,
      accounts: [],
    },
    by_segment: [
      seg("travel_agency", 0.46, 20, 6),
      seg("individual", 0.28, 18, 18),
      seg("staff_travel", 0.18, 7, 3),
      seg("authority", 0.08, 3, 1),
      seg("unclassified", 0, 0, 0),
    ],
    by_seller: [],
    by_service: [
      { service: "hotel", sales: Math.round(sales * 0.34) },
      { service: "flight", sales: Math.round(sales * 0.27) },
      { service: "transport", sales: Math.round(sales * 0.16) },
      { service: "umrah", sales: Math.round(sales * 0.14) },
      { service: "daytrip", sales: Math.round(sales * 0.09) },
    ],
    top_customers: [
      {
        id: "d1",
        name: "شركة الواحة للسياحة (تجريبي)",
        segment: "travel_agency",
        sales: 168_000,
        bookings: 9,
      },
      {
        id: "d2",
        name: "رحلات النيل الذهبي (تجريبي)",
        segment: "travel_agency",
        sales: 121_500,
        bookings: 6,
      },
      {
        id: "d3",
        name: "مجموعة الدلتا للصناعات (تجريبي)",
        segment: "staff_travel",
        sales: 96_000,
        bookings: 4,
      },
      {
        id: "d4",
        name: "سفريات الأفق (تجريبي)",
        segment: "travel_agency",
        sales: 74_000,
        bookings: 4,
      },
      {
        id: "d5",
        name: "الهيئة العامة للتنمية (تجريبي)",
        segment: "authority",
        sales: 69_120,
        bookings: 3,
      },
    ],
    trend: [
      {
        month: "2026-11-01",
        source: "demo",
        sales,
        bookings: 48,
        profit_realized: 98_400,
        revenue: 656_000,
        collections: 612_000,
      },
    ],
    viewer: { profit: true, finance: true, general_manager: true },
  };
}

/** demo daily sales for the cumulative chart: 864,000 spread over 1 → 28 November, steady with small waves */
export function demoDaily(): Pick<ExplainRow, "day" | "egp">[] {
  const w = Array.from({ length: 28 }, (_, i) => 1 + 0.35 * Math.sin(i * 1.3));
  const sum = w.reduce((s, x) => s + x, 0);
  let left = 864_000;
  return w.map((x, i) => {
    const v = i === 27 ? left : Math.round((864_000 * x) / sum);
    left -= v;
    return { day: `2026-11-${String(i + 1).padStart(2, "0")}`, egp: v };
  });
}
