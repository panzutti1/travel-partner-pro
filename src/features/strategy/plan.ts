// «الأهداف والتوزيع» (owner 2026-11-29): pure helpers of the plan editor and its progress. The server
// (strat_private.plan_check / plan_progress_of) is the authority; these mirror its rules for live hints only.
import type { Segment } from "./api";
import { SEGMENT_LABEL, SERVICE_LABEL, fmtMoney } from "./model";

export type PlanMetric =
  | "sales"
  | "bookings"
  | "profit"
  | "margin"
  | "collections"
  | "receivables"
  | "new_customers";
export type PlanDim = "employee" | "segment" | "customer" | "service";
export type MetricKind = "sum" | "ratio" | "stock";
export type Months = Record<string, number>;

export type Allocation = { dim: PlanDim; ref: string; label?: string; months: Months };
export type Objective = {
  metric: PlanMetric;
  title?: string;
  weight: number;
  months: Months;
  allocations: Allocation[];
};
export type PlanContent = { objectives: Objective[] };

export const METRIC: Record<
  PlanMetric,
  {
    label: string;
    kind: MetricKind;
    unit: "money" | "count" | "pct";
    dims: PlanDim[];
    hint: string;
  }
> = {
  sales: {
    label: "المبيعات",
    kind: "sum",
    unit: "money",
    dims: ["employee", "segment", "customer", "service"],
    hint: "قيمة الحجوزات بيوم إنشائها، للي باع — المؤكد والمستني المورد، من غير الملغي.",
  },
  bookings: {
    label: "عدد الحجوزات",
    kind: "sum",
    unit: "count",
    dims: ["employee", "segment", "customer"],
    hint: "الحجز الواحد يتعد مرة واحدة حتى لو فيه كذا خدمة.",
  },
  profit: {
    label: "مجمل الربح المحقق",
    kind: "sum",
    unit: "money",
    dims: ["employee", "segment", "customer", "service"],
    hint: "زي «القيادة التنفيذية» بالظبط: ربح الحجوزات اللي بدأت + الإضافات الصافية على الحسابات (الإضافات للشركة والعملاء وأنواعهم بس).",
  },
  margin: {
    label: "هامش الربح",
    kind: "ratio",
    unit: "pct",
    dims: ["employee", "segment", "customer", "service"],
    hint: "نسبة — الربح المحقق ÷ الإيراد المعترف بيه، زي «القيادة التنفيذية». الأهداف بتتكتب % ومش لازم مجموعها يساوي حاجة.",
  },
  collections: {
    label: "التحصيل المؤكد",
    kind: "sum",
    unit: "money",
    dims: ["employee", "segment", "customer"],
    hint: "الفلوس اللي الحسابات أكدت وصولها، بيوم التأكيد.",
  },
  receivables: {
    label: "المديونية على العملاء",
    kind: "stock",
    unit: "money",
    dims: ["segment", "customer"],
    hint: "رصيد — اكتب أقصى مديونية مقبولة في كل شهر. أقل = أحسن.",
  },
  new_customers: {
    label: "عملاء جدد",
    kind: "sum",
    unit: "count",
    dims: ["employee", "segment"],
    hint: "أول حجز غير ملغي للعميل، للي عمله.",
  },
};
export const METRIC_ORDER: PlanMetric[] = [
  "sales",
  "bookings",
  "profit",
  "margin",
  "collections",
  "receivables",
  "new_customers",
];

export const DIM_LABEL: Record<PlanDim, string> = {
  employee: "الموظفين",
  segment: "نوع العميل",
  customer: "العملاء",
  service: "نوع الخدمة",
};

export const SEGMENT_REFS = Object.keys(SEGMENT_LABEL) as Segment[];
export const SERVICE_REFS = Object.keys(SERVICE_LABEL);

export function refLabel(a: Pick<Allocation, "dim" | "ref" | "label">): string {
  if (a.dim === "segment") return SEGMENT_LABEL[a.ref as Segment] ?? a.ref;
  if (a.dim === "service") return SERVICE_LABEL[a.ref] ?? a.ref;
  return a.label || "—";
}

/** every month of the period as YYYY-MM */
export function planMonths(from: string, to: string): string[] {
  const out: string[] = [];
  let [y = 2026, m = 1] = from.slice(0, 7).split("-").map(Number);
  const [ty = y, tm = m] = to.slice(0, 7).split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 24) break;
  }
  return out;
}

const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
export function monthName(ym: string): string {
  const [y, m = 1] = ym.split("-").map(Number);
  return `${AR_MONTHS[m - 1] ?? ym} ${y}`;
}

/** a typed amount → number (Arabic digits, separators); "" → null; bad → NaN */
export function readNum(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[,،٬\s]/g, "")
    .replace("٫", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

export const sumMonths = (m: Months) => Object.values(m).reduce((a, v) => a + (v || 0), 0);

export function fmtTarget(v: number | null | undefined, metric: PlanMetric): string {
  if (v == null) return "—";
  const u = METRIC[metric].unit;
  if (u === "money") return fmtMoney(v);
  if (u === "pct") return `${v}%`;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(v);
}

/** S7 mirror: per split used and per month, the allocated sum minus the company target (sum metrics only) */
export function splitGaps(
  o: Objective,
  months: string[],
): { dim: PlanDim; month: string; gap: number }[] {
  if (METRIC[o.metric].kind !== "sum") return [];
  const dims = [...new Set(o.allocations.map((a) => a.dim))];
  const out: { dim: PlanDim; month: string; gap: number }[] = [];
  for (const dim of dims)
    for (const m of months) {
      const s = o.allocations
        .filter((a) => a.dim === dim)
        .reduce((x, a) => x + (a.months[m] ?? 0), 0);
      const gap = Math.round((s - (o.months[m] ?? 0)) * 100) / 100;
      if (Math.abs(gap) >= 0.01) out.push({ dim, month: m, gap });
    }
  return out;
}

/** what still stops approval, in the server's words where it matters */
export function planProblems(c: PlanContent, months: string[]): string[] {
  const out: string[] = [];
  if (!c.objectives.length) out.push("ضيف هدف واحد على الأقل");
  const w = c.objectives.reduce((a, o) => a + (o.weight || 0), 0);
  if (c.objectives.length && Math.abs(w - 100) >= 0.01)
    out.push(`مجموع الأوزان ${w}% ولازم يكون 100%`);
  for (const o of c.objectives) {
    const name = o.title || METRIC[o.metric].label;
    const missing = months.filter((m) => o.months[m] == null);
    if (missing.length) out.push(`«${name}»: اكتب هدف ${missing.map(monthName).join("، ")}`);
    if (o.allocations.some((a) => !a.ref)) out.push(`«${name}»: سطر توزيع من غير اختيار`);
    for (const g of splitGaps(o, months))
      out.push(
        `«${name}» ${monthName(g.month)}: توزيع ${DIM_LABEL[g.dim]} ${g.gap > 0 ? "زيادة" : "ناقص"} ${fmtTarget(Math.abs(g.gap), o.metric)}`,
      );
  }
  return out;
}

/** spread a total evenly over the months (rounded; the last month takes the rest) */
export function spread(total: number, months: string[], metric: PlanMetric): Months {
  const out: Months = {};
  if (!months.length) return out;
  if (METRIC[metric].kind !== "sum") {
    for (const m of months) out[m] = total;
    return out;
  }
  const each = Math.floor(total / months.length);
  months.forEach((m, i) => {
    out[m] = i === months.length - 1 ? total - each * (months.length - 1) : each;
  });
  return out;
}

export function emptyObjective(metric: PlanMetric): Objective {
  return { metric, weight: 0, months: {}, allocations: [] };
}

// ── progress (server answer) ──────────────────────────────────────────────────────────────────────────────
export type LineState = "measured" | "not_due" | "no_data" | "hidden";

export const STATE_WORD: Record<LineState, string> = {
  measured: "",
  not_due: "لسه مش وقته",
  no_data: "مفيش بيانات",
  hidden: "مش ظاهر بصلاحيتك",
};
export type AllocProgress = {
  dim: PlanDim;
  ref: string;
  label: string | null;
  target_cum: number | null;
  target_total: number | null;
  actual: number | null;
  state: LineState;
  pct?: number;
};
export type ObjectiveProgress = {
  metric: PlanMetric;
  title: string | null;
  kind: MetricKind;
  weight: number;
  target_cum: number | null;
  original_target_cum: number | null;
  target_total: number | null;
  actual: number | null;
  state: LineState;
  pct?: number;
  allocations: AllocProgress[];
};
export type PlanProgress = {
  plan_id: string;
  version_id: string;
  name: string;
  version: number;
  from: string;
  to: string;
  as_of: string;
  approved_at: string | null;
  approved_by: string | null;
  achievement: number | null;
  coverage: number;
  status: "on_track" | "at_risk" | "behind" | "insufficient";
  over: { metric: PlanMetric; title: string | null; pct: number }[];
  objectives: ObjectiveProgress[];
};

export function pctTone(pct: number | undefined): "good" | "warn" | "bad" | "none" {
  if (pct == null) return "none";
  return pct >= 95 ? "good" : pct >= 80 ? "warn" : "bad";
}
