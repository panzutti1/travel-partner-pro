// «الأهداف والتوزيع» redesign (owner 2026-11-30): pure helpers of the four-step plan wizard
// (رؤية الشركة → الأهداف الرئيسية → التوزيع → المراجعة والاعتماد). The plan content is unchanged
// ({objectives:[{metric, weight, months, allocations}]}); «مجالات العمل» are the plan's `service` split.
// Nothing here invents data: history comes from `strategy_overview.trend` and is used only when it is enough.
import {
  DIM_LABEL,
  METRIC,
  fmtTarget,
  monthName,
  sumMonths,
  splitGaps,
  type Allocation,
  type Months,
  type Objective,
  type PlanContent,
  type PlanDim,
  type PlanMetric,
} from "./plan";
import { SERVICE_LABEL } from "./model";

export type Step = 1 | 2 | 3 | 4;
export const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "رؤية الشركة" },
  { n: 2, label: "الأهداف الرئيسية" },
  { n: 3, label: "التوزيع" },
  { n: 4, label: "المراجعة والاعتماد" },
];

export type Vision = { vision: string; mission: string; values: string[] };
export const VISION_MAX = 200;
export const MISSION_MAX = 300;

/** what still stops leaving step 1 (the vision is one for the whole company) */
export function visionProblems(v: Vision): string[] {
  const out: string[] = [];
  if (!v.vision.trim()) out.push("اكتب رؤية الشركة");
  else if (v.vision.trim().length > VISION_MAX) out.push(`الرؤية أطول من ${VISION_MAX} حرف`);
  if (!v.mission.trim()) out.push("اكتب رسالة الشركة");
  else if (v.mission.trim().length > MISSION_MAX) out.push(`الرسالة أطول من ${MISSION_MAX} حرف`);
  if (!v.values.length) out.push("ضيف قيمة واحدة على الأقل");
  return out;
}

export function addValue(values: string[], raw: string): string[] {
  const v = raw.trim().slice(0, 40);
  if (!v || values.includes(v) || values.length >= 12) return values;
  return [...values, v];
}

// ── canned, general suggestions (never from the company's data; always labeled so) ──
export const VISION_SUGGESTIONS = [
  "أن نكون الشركة الأولى في مصر في تنظيم الرحلات والإقامة بخدمة يثق بها عملاؤنا وشركاؤنا.",
  "أن نصبح الشريك السياحي المفضل للشركات ووكالات السفر في مصر والمنطقة.",
  "أن نقدّم تجربة سفر متكاملة وموثوقة تجعل كل عميل يعود إلينا ويرشحنا لغيره.",
];
export const MISSION_SUGGESTIONS = [
  "نقدّم حجوزات الفنادق والنقل والرحلات والعمرة بأسعار تنافسية وخدمة سريعة ودقيقة، ونبني علاقات طويلة مع عملائنا ومورّدينا.",
  "نخدم الشركات والأفراد بحلول سفر متكاملة من الحجز حتى العودة، بفريق محترف وشفافية كاملة في الأسعار والمواعيد.",
  "نربط عملاءنا بأفضل الفنادق والخدمات السياحية في مصر، ونضمن تنفيذ كل حجز كما وعدنا.",
];
export const VALUE_SUGGESTIONS = [
  "الجودة",
  "تجربة العميل",
  "الشفافية",
  "الالتزام",
  "الابتكار",
  "الشراكة",
  "السلامة",
  "الاستدامة",
  "سرعة الاستجابة",
];

// ── period presets of a new plan ──
export function addMonths(ym: string, n: number): string {
  const [y = 2026, m = 1] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
export function presetEnd(from: string, kind: "annual" | "quarter"): string {
  return addMonths(from, kind === "annual" ? 11 : 2);
}

// ── objectives ──
/** the period's target of an objective: sum metrics add up, ratio / stock show the average of typed months */
export function objectiveTotal(o: Objective): number | null {
  const typed = Object.values(o.months).filter((v) => v != null);
  if (!typed.length) return null;
  if (METRIC[o.metric].kind === "sum") return sumMonths(o.months);
  return Math.round((sumMonths(o.months) / typed.length) * 100) / 100;
}

export function monthsFilled(o: Objective, months: string[]): number {
  return months.filter((m) => o.months[m] != null).length;
}

/** round a value the way the metric is typed (counts whole, money whole pounds, % two decimals) */
function roundFor(metric: PlanMetric, v: number): number {
  return METRIC[metric].unit === "pct" ? Math.round(v * 100) / 100 : Math.round(v);
}

/**
 * split `total` by `weights` in the metric's unit, never below 0, adding up to `total` exactly
 * (largest remainder; any fraction below one unit goes to the biggest weight).
 */
export function allocate(total: number, weights: number[], metric: PlanMetric): number[] {
  const unit = METRIC[metric].unit === "pct" ? 0.01 : 1;
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sw = w.reduce((a, x) => a + x, 0);
  if (!w.length) return [];
  if (total <= 0 || sw <= 0) return w.map(() => 0);
  const units = Math.floor(total / unit + 1e-9);
  const raw = w.map((x) => (units * x) / sw);
  const out = raw.map((x) => Math.floor(x + 1e-9));
  let left = units - out.reduce((a, x) => a + x, 0);
  const order = raw
    .map((x, i) => ({ i, f: x - Math.floor(x + 1e-9), w: w[i] ?? 0 }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.f - a.f || b.w - a.w);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left -= 1)
    out[order[k]!.i]! += 1;
  const res = out.map((x) => Math.round(x * unit * 100) / 100);
  const rest = Math.round((total - res.reduce((a, x) => a + x, 0)) * 100) / 100;
  if (rest > 0) {
    const big = w.indexOf(Math.max(...w));
    res[big] = Math.round(((res[big] ?? 0) + rest) * 100) / 100;
  }
  return res;
}

/** spread a total over the months by weights (equal when none); the last month takes the rounding */
export function distribute(
  total: number,
  months: string[],
  metric: PlanMetric,
  weights?: Record<string, number> | null,
): Months {
  const out: Months = {};
  if (!months.length) return out;
  if (METRIC[metric].kind !== "sum") {
    for (const m of months) out[m] = total;
    return out;
  }
  const parts = allocate(
    total,
    months.map((m) => Math.max(0, weights?.[m] ?? 1)),
    metric,
  );
  months.forEach((m, i) => {
    out[m] = parts[i] ?? 0;
  });
  return out;
}

/** a new period total for an objective keeps the current monthly shape when there is one */
export function setObjectiveTotal(o: Objective, total: number, months: string[]): Objective {
  const cur = objectiveTotal(o);
  const full = months.every((m) => o.months[m] != null);
  const shaped = METRIC[o.metric].kind === "sum" && full && cur && cur > 0 ? o.months : null;
  return withCompanyMonths(o, distribute(total, months, o.metric, shaped));
}

/**
 * the company's months change in bulk → every split of an additive metric keeps its share of the period
 * (same share each month, balanced exactly, never below 0); months the company no longer has are removed
 * from the splits too. Ratio / stock splits are free targets and stay as typed.
 */
export function withCompanyMonths(o: Objective, next: Months): Objective {
  if (METRIC[o.metric].kind !== "sum") return { ...o, months: next };
  const before = sumMonths(o.months);
  const allocations = o.allocations.map((a) => {
    const months: Months = {};
    for (const [m, v] of Object.entries(a.months)) if (m in next) months[m] = v;
    return { ...a, months };
  });
  for (const dim of [...new Set(o.allocations.map((a) => a.dim))]) {
    const idx = allocations.map((a, i) => (a.dim === dim ? i : -1)).filter((i) => i >= 0);
    const shares = idx.map((i) => (before > 0 ? sumMonths(o.allocations[i]!.months) / before : 0));
    const full = Math.abs(shares.reduce((a, x) => a + x, 0) - 1) < 0.0001;
    for (const m of Object.keys(next)) {
      const c = next[m] ?? 0;
      const parts = full
        ? allocate(c, shares, o.metric)
        : shares.map((x) => Math.max(0, roundFor(o.metric, c * x)));
      idx.forEach((i, j) => {
        allocations[i]!.months[m] = parts[j] ?? 0;
      });
    }
  }
  return { ...o, months: next, allocations };
}

/**
 * ONE company month typed by hand → only that month of each split follows, by that month's own split
 * (or the period shares when the month had nothing); the other months keep what was typed.
 */
export function withCompanyMonth(o: Objective, month: string, value: number | null): Objective {
  const months = { ...o.months };
  if (value == null) delete months[month];
  else months[month] = value;
  if (METRIC[o.metric].kind !== "sum")
    return value == null
      ? {
          ...o,
          months,
          allocations: o.allocations.map((a) => {
            const m = { ...a.months };
            delete m[month];
            return { ...a, months: m };
          }),
        }
      : { ...o, months };
  const before = sumMonths(o.months);
  const allocations = o.allocations.map((a) => ({ ...a, months: { ...a.months } }));
  for (const dim of [...new Set(o.allocations.map((a) => a.dim))]) {
    const idx = allocations.map((a, i) => (a.dim === dim ? i : -1)).filter((i) => i >= 0);
    if (value == null) {
      idx.forEach((i) => delete allocations[i]!.months[month]);
      continue;
    }
    const own = idx.map((i) => o.allocations[i]!.months[month] ?? 0);
    const ownSum = own.reduce((a, x) => a + x, 0);
    const shares =
      ownSum > 0 && Math.abs(ownSum - (o.months[month] ?? 0)) < 0.01
        ? own
        : idx.map((i) => (before > 0 ? sumMonths(o.allocations[i]!.months) / before : 0));
    const sw = shares.reduce((a, x) => a + x, 0);
    const full =
      ownSum > 0 ? Math.abs(ownSum - (o.months[month] ?? 0)) < 0.01 : Math.abs(sw - 1) < 0.0001;
    const parts = full
      ? allocate(value, shares, o.metric)
      : shares.map((x) => Math.max(0, roundFor(o.metric, value * x)));
    idx.forEach((i, j) => {
      allocations[i]!.months[month] = parts[j] ?? 0;
    });
  }
  return { ...o, months, allocations };
}

// ── business areas («مجالات العمل» = the service split) ──
export const AREA_REFS = Object.keys(SERVICE_LABEL);
export const areaLabel = (ref: string) => SERVICE_LABEL[ref] ?? ref;
export const supportsAreas = (metric: PlanMetric) => METRIC[metric].dims.includes("service");

export type AreaRow = { index: number; ref: string; label: string; value: number; pct: number };

/** one row per service line of the objective: its period value and share of the company target */
export function areaRows(o: Objective): AreaRow[] {
  const total = sumMonths(o.months);
  const sum = METRIC[o.metric].kind === "sum";
  return o.allocations
    .map((a, index) => ({ a, index }))
    .filter((x) => x.a.dim === "service")
    .map(({ a, index }) => {
      const typed = Object.keys(a.months).length;
      const value = sum ? sumMonths(a.months) : typed ? sumMonths(a.months) / typed : 0;
      return {
        index,
        ref: a.ref,
        label: a.ref ? areaLabel(a.ref) : "اختار المجال…",
        value: sum ? value : Math.round(value * 100) / 100,
        pct: sum && total > 0 ? Math.round((10000 * value) / total) / 100 : 0,
      };
    });
}

/**
 * set the shares of the business areas (percent of the company target, by area index in `allocations`):
 * every month = the company month × the share; when the shares make 100% the last area takes the rounding.
 */
export function setAreaShares(o: Objective, shares: Record<number, number>): Objective {
  const rows = o.allocations.map((a, i) => ({ a, i })).filter((x) => x.a.dim === "service");
  const total = rows.reduce((s, r) => s + (shares[r.i] ?? 0), 0);
  const full = Math.abs(total - 100) < 0.01;
  const allocations = o.allocations.map((a) => ({ ...a, months: { ...a.months } }));
  for (const m of Object.keys(o.months)) {
    const c = o.months[m] ?? 0;
    const w = rows.map(({ i }) => shares[i] ?? 0);
    const parts = full
      ? allocate(c, w, o.metric)
      : w.map((x) => Math.max(0, roundFor(o.metric, (c * x) / 100)));
    rows.forEach(({ i }, j) => {
      allocations[i]!.months[m] = parts[j] ?? 0;
    });
  }
  return { ...o, allocations };
}

/** a ratio metric's area target (the same % every month) */
export function setAreaFlat(o: Objective, index: number, value: number | null): Objective {
  const months: Months = {};
  if (value != null) for (const m of Object.keys(o.months)) months[m] = value;
  return {
    ...o,
    allocations: o.allocations.map((a, i) => (i === index ? { ...a, months } : a)),
  };
}

export function sharesOf(o: Objective): Record<number, number> {
  return Object.fromEntries(areaRows(o).map((r) => [r.index, r.pct]));
}

export function addArea(o: Objective, ref: string): Objective {
  const a: Allocation = { dim: "service", ref, label: areaLabel(ref), months: {} };
  if (METRIC[o.metric].kind !== "sum")
    for (const m of Object.keys(o.months)) a.months[m] = o.months[m] ?? 0;
  return { ...o, allocations: [...o.allocations, a] };
}

export function removeAllocation(o: Objective, index: number): Objective {
  return { ...o, allocations: o.allocations.filter((_, i) => i !== index) };
}

export type AreaState = {
  total: number;
  allocated: number;
  remaining: number;
  pct: number;
  rows: number;
  /** 100% only when the areas really cover the target every month */
  complete: boolean;
};
export function areaState(o: Objective, months: string[]): AreaState {
  const rows = areaRows(o);
  const total = sumMonths(o.months);
  const allocated = rows.reduce((a, r) => a + r.value, 0);
  const gaps = splitGaps(
    { ...o, allocations: o.allocations.filter((a) => a.dim === "service") },
    months,
  );
  const service = o.allocations.filter((a) => a.dim === "service");
  const allMonths = months.every((m) => o.months[m] != null);
  const complete =
    METRIC[o.metric].kind === "sum"
      ? rows.length > 0 && total > 0 && allMonths && gaps.length === 0 && rows.every((r) => !!r.ref)
      : rows.length > 0 &&
        service.every((a) => !!a.ref && months.every((m) => a.months[m] != null));
  const pct =
    METRIC[o.metric].kind !== "sum"
      ? complete
        ? 100
        : 0
      : total > 0
        ? Math.min(complete ? 100 : 99.9, Math.floor((10000 * allocated) / total) / 100)
        : 0;
  return {
    total,
    allocated: Math.round(allocated * 100) / 100,
    remaining: Math.round((total - allocated) * 100) / 100,
    pct,
    rows: rows.length,
    complete,
  };
}

// ── history (strategy_overview.trend, last 12 months) ──
export type TrendRow = {
  month: string;
  sales: number;
  bookings: number;
  profit_realized?: number | null;
  revenue?: number | null;
  collections?: number | null;
};
export const HISTORY_MIN_MONTHS = 6;

function trendValue(r: TrendRow, metric: PlanMetric): number | null {
  switch (metric) {
    case "sales":
      return r.sales;
    case "bookings":
      return r.bookings;
    case "profit":
      return r.profit_realized ?? null;
    case "collections":
      return r.collections ?? null;
    case "margin":
      return r.revenue && r.profit_realized != null
        ? Math.round((10000 * r.profit_realized) / r.revenue) / 100
        : null;
    default:
      return null;
  }
}

/** the company's actual value per calendar month (MM → value), only months that had activity */
export function historyByMonth(trend: TrendRow[] | undefined, metric: PlanMetric) {
  const out: Record<string, number> = {};
  for (const r of trend ?? []) {
    const v = trendValue(r, metric);
    if (v != null && v > 0) out[r.month.slice(5, 7)] = v;
  }
  return out;
}

/** reliable history = at least HISTORY_MIN_MONTHS months with activity in the last 12 */
export function historyReliable(trend: TrendRow[] | undefined, metric: PlanMetric): boolean {
  return Object.keys(historyByMonth(trend, metric)).length >= HISTORY_MIN_MONTHS;
}

/** weights for the plan months from last year's same calendar months (null when not reliable) */
export function historyWeights(
  trend: TrendRow[] | undefined,
  metric: PlanMetric,
  months: string[],
): Record<string, number> | null {
  if (!historyReliable(trend, metric)) return null;
  const h = historyByMonth(trend, metric);
  const known = Object.values(h);
  const avg = known.reduce((a, x) => a + x, 0) / known.length;
  return Object.fromEntries(months.map((m) => [m, h[m.slice(5, 7)] ?? avg]));
}

/**
 * an ILLUSTRATIVE tourism season shape for Egypt (general knowledge, not the company's numbers):
 * winter sun + year-end holidays high, summer (coast / Eid) high, the shoulder months lower.
 * Always shown as «إرشادي» and only applied by the user.
 */
export const SEASON_SHAPE: Record<string, number> = {
  "01": 1.05,
  "02": 0.95,
  "03": 1.0,
  "04": 1.0,
  "05": 0.9,
  "06": 1.05,
  "07": 1.2,
  "08": 1.2,
  "09": 0.9,
  "10": 1.0,
  "11": 0.85,
  "12": 1.1,
};
export function seasonWeights(months: string[]): Record<string, number> {
  return Object.fromEntries(months.map((m) => [m, SEASON_SHAPE[m.slice(5, 7)] ?? 1]));
}

// ── validation (step 3 checklist and step 4 readiness) ──
export type Check = { key: string; label: string; ok: boolean; detail?: string; blocking: boolean };

export function checklist(c: PlanContent, months: string[], vision: Vision | null): Check[] {
  const objs = c.objectives;
  const weights = objs.reduce((a, o) => a + (o.weight || 0), 0);
  const noTarget = objs.filter((o) => monthsFilled(o, months) === 0);
  const partial = objs.filter((o) => {
    const f = monthsFilled(o, months);
    return f > 0 && f < months.length;
  });
  const unbalanced = objs.filter((o) => splitGaps(o, months).length > 0);
  const unpicked = objs.filter((o) => o.allocations.some((a) => !a.ref));
  const noAreas = objs.filter((o) => supportsAreas(o.metric) && !areaState(o, months).rows);
  const names = (xs: Objective[]) => xs.map((o) => o.title || METRIC[o.metric].label).join("، ");
  return [
    {
      key: "objectives",
      label: "فيه أهداف للخطة",
      ok: objs.length > 0,
      blocking: true,
      ...(objs.length ? {} : { detail: "ضيف هدف واحد على الأقل" }),
    },
    {
      key: "targets",
      label: "كل الأهداف ليها مستهدف",
      ok: objs.length > 0 && noTarget.length === 0,
      blocking: true,
      ...(noTarget.length ? { detail: `من غير مستهدف: ${names(noTarget)}` } : {}),
    },
    {
      key: "weights",
      label: "مجموع أوزان الأهداف 100%",
      ok: objs.length > 0 && Math.abs(weights - 100) < 0.01,
      blocking: true,
      ...(Math.abs(weights - 100) >= 0.01 ? { detail: `المجموع دلوقتي ${weights}%` } : {}),
    },
    {
      key: "months",
      label: "التوزيع الشهري كامل",
      ok: objs.length > 0 && partial.length === 0 && noTarget.length === 0,
      blocking: true,
      ...(partial.length ? { detail: `شهور ناقصة في: ${names(partial)}` } : {}),
    },
    {
      key: "balanced",
      label: "مجموع كل توزيع = هدف الشركة",
      ok: unbalanced.length === 0 && unpicked.length === 0,
      blocking: true,
      ...(unbalanced.length || unpicked.length
        ? {
            detail: [
              unbalanced.length ? `مش متوازن: ${names(unbalanced)}` : "",
              unpicked.length ? `سطر من غير اختيار: ${names(unpicked)}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          }
        : {}),
    },
    {
      key: "rules",
      label: "القيم في حدودها (الأوزان، الهامش، من غير تكرار)",
      ok: extraProblems(c).length === 0,
      blocking: true,
      ...(extraProblems(c).length ? { detail: extraProblems(c).join(" · ") } : {}),
    },
    {
      key: "areas",
      label: "الأهداف موزّعة على مجالات العمل",
      ok: noAreas.length === 0,
      blocking: false,
      ...(noAreas.length ? { detail: `اختياري — مش موزّع: ${names(noAreas)}` } : {}),
    },
    {
      key: "vision",
      label: "رؤية ورسالة وقيم الشركة مكتوبة",
      ok: !!vision && visionProblems(vision).length === 0,
      blocking: false,
      ...(vision && visionProblems(vision).length
        ? { detail: visionProblems(vision).join("، ") }
        : {}),
    },
  ];
}

/** server rules `planProblems` doesn't mirror: margin ≤ 100, weights 0–100, a split line chosen twice */
export function extraProblems(c: PlanContent): string[] {
  const out: string[] = [];
  for (const o of c.objectives) {
    const name = o.title || METRIC[o.metric].label;
    if (o.weight < 0 || o.weight > 100) out.push(`«${name}»: الوزن لازم بين 0 و100`);
    if (o.metric === "margin") {
      const vals = [
        ...Object.values(o.months),
        ...o.allocations.flatMap((a) => Object.values(a.months)),
      ];
      if (vals.some((v) => v > 100)) out.push(`«${name}»: الهامش مايزيدش عن 100%`);
    }
    const seen = new Set<string>();
    for (const a of o.allocations) {
      const k = `${a.dim}:${a.ref}`;
      if (a.ref && seen.has(k))
        out.push(`«${name}»: «${a.label || a.ref}» متكرر في ${DIM_LABEL[a.dim]}`);
      seen.add(k);
    }
  }
  return out;
}

export const readyToApprove = (checks: Check[]) => checks.every((c) => c.ok || !c.blocking);

// ── recommendations: «من أرقامك» (data) vs «اقتراح عام» (general), never mixed ──
export type Insight = {
  kind: "strategy" | "warning" | "missing";
  source: "data" | "general";
  title: string;
  /** what was detected · why it matters · what to do */
  what: string;
  why: string;
  action: string;
};

export function insights(
  c: PlanContent,
  months: string[],
  trend: TrendRow[] | undefined,
  byService: { service: string; sales: number }[] | undefined,
  history: "ready" | "loading" | "error" = "ready",
): Insight[] {
  const out: Insight[] = [];
  if (history === "error")
    out.push({
      kind: "missing",
      source: "data",
      title: "تعذر تحميل أرقام آخر 12 شهر",
      what: "مقدرناش نجيب الأداء الفعلي دلوقتي، فمفيش مقارنة بأرقامك.",
      why: "التوصيات المبنية على أرقامك محتاجاها.",
      action: "حدّث الصفحة بعد شوية.",
    });
  const sales = c.objectives.find((o) => o.metric === "sales");
  const profit = c.objectives.find((o) => o.metric === "profit");
  const margin = c.objectives.find((o) => o.metric === "margin");
  const salesHist = historyByMonth(trend, "sales");
  const histMonths = Object.keys(salesHist).length;

  // data: plan vs the last 12 months (nothing while loading or failed)
  if (history !== "ready") {
    // said above (error) or still loading
  } else if (histMonths < HISTORY_MIN_MONTHS) {
    out.push({
      kind: "missing",
      source: "data",
      title: "مفيش بيانات فعلية كفاية للمقارنة",
      what: `فيه ${histMonths} شهر بس بمبيعات فعلية في آخر 12 شهر (محتاجين ${HISTORY_MIN_MONTHS} على الأقل).`,
      why: "من غيرها مانقدرش نقول إن الهدف واقعي ولا نوزّعه حسب موسمك الحقيقي.",
      action: "وزّع بالتساوي أو بالشكل الإرشادي للموسم، وراجع الخطة لما يتجمّع تاريخ.",
    });
  } else if (sales) {
    const last = Object.values(salesHist).reduce((a, x) => a + x, 0);
    const planYear = (sumMonths(sales.months) / Math.max(1, months.length)) * 12;
    if (last > 0 && planYear > 0) {
      const g = Math.round(((planYear - last) / last) * 100);
      out.push({
        kind: g > 50 ? "warning" : "strategy",
        source: "data",
        title:
          g >= 0
            ? `هدف المبيعات أعلى من آخر 12 شهر بـ ${g}%`
            : `هدف المبيعات أقل من آخر 12 شهر بـ ${-g}%`,
        what: `مبيعاتك الفعلية آخر 12 شهر ${fmtTarget(last, "sales")} — والخطة على أساس سنوي ${fmtTarget(planYear, "sales")}.`,
        why:
          g > 50
            ? "نمو كبير محتاج خطة تنفيذ واضحة (فريق، موردين، تسويق)."
            : "مقارنة الهدف بالأداء الفعلي بتبيّن إن كان واقعي.",
        action:
          g > 50
            ? "راجع الهدف أو وزّعه على الموظفين ومجالات العمل عشان كل واحد يعرف نصيبه."
            : "تمام — تابع الإنجاز شهر بشهر بعد الاعتماد.",
      });
    }
    // seasonality: the two strongest months of last year vs their share in the plan
    const inPlan = new Set(months.map((m) => m.slice(5, 7)));
    const histIn = Object.entries(salesHist).filter(([mm]) => inPlan.has(mm));
    const histInTotal = histIn.reduce((a, [, v]) => a + v, 0);
    const top = [...histIn]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([mm]) => mm);
    const histShare =
      histIn.length > 2 && histInTotal > 0
        ? top.reduce((a, mm) => a + (salesHist[mm] ?? 0), 0) / histInTotal
        : 0;
    const total = sumMonths(sales.months);
    const planShare =
      total > 0
        ? months
            .filter((m) => top.includes(m.slice(5, 7)))
            .reduce((a, m) => a + (sales.months[m] ?? 0), 0) / total
        : 0;
    if (total > 0 && histShare > 0 && histShare - planShare > 0.05) {
      out.push({
        kind: "strategy",
        source: "data",
        title: "الشهور القوية عندك متوزّع عليها أقل من حجمها",
        what: `${top.map((mm) => monthName(`2000-${mm}`).replace(" 2000", "")).join(" و")} كانوا ${Math.round(histShare * 100)}% من مبيعاتك في نفس شهور الخطة — وفي الخطة ${Math.round(planShare * 100)}%.`,
        why: "التوزيع اللي بيمشي مع موسمك بيخلي متابعة الشهور أدق.",
        action: "جرّب «حسب أداء آخر 12 شهر» في التوزيع الشهري.",
      });
    }
  }

  // data: plan areas vs the actual service mix of the last 12 months
  const mixTotal = (byService ?? []).reduce((a, s) => a + (s.sales || 0), 0);
  if (history === "ready" && sales && mixTotal > 0 && histMonths >= HISTORY_MIN_MONTHS) {
    const rows = areaRows(sales);
    const planTotal = sumMonths(sales.months);
    if (rows.length && planTotal > 0) {
      let worst: { label: string; plan: number; hist: number } | null = null;
      for (const r of rows) {
        const h = (byService ?? []).find((s) => s.service === r.ref)?.sales ?? 0;
        const hist = Math.round((100 * h) / mixTotal);
        if (!worst || Math.abs(r.pct - hist) > Math.abs(worst.plan - worst.hist))
          worst = { label: r.label, plan: r.pct, hist };
      }
      if (worst && Math.abs(worst.plan - worst.hist) >= 15)
        out.push({
          kind: "warning",
          source: "data",
          title: `«${worst.label}» في الخطة بعيد عن الفعلي`,
          what: `نصيبه في الخطة ${worst.plan}% وفي مبيعات آخر 12 شهر ${worst.hist}%.`,
          why: "فرق كبير معناه تغيير في شغل الشركة — لازم يبقى مقصود.",
          action: "لو مقصود، حط خطة لزيادته؛ لو لأ، قرّب النسبة من الفعلي.",
        });
    }
  }

  // plan itself: profit vs sales vs margin consistency (from the typed targets only)
  if (sales && profit && margin) {
    const s = sumMonths(sales.months);
    const p = sumMonths(profit.months);
    const m = Object.values(margin.months).length
      ? sumMonths(margin.months) / Object.values(margin.months).length
      : null;
    if (s > 0 && p > 0 && m != null) {
      const implied = Math.round((10000 * p) / s) / 100;
      if (Math.abs(implied - m) >= 3)
        out.push({
          kind: "warning",
          source: "data",
          title: "الربح والمبيعات والهامش مش ماشيين مع بعض",
          what: `هدف الربح ÷ هدف المبيعات = ${implied}% — وهدف الهامش ${m}%.`,
          why: "الهامش بيتحسب على الإيراد المعترف بيه، بس الفرق الكبير غالبًا معناه رقم مكتوب غلط.",
          action: "راجع هدف الربح أو الهامش.",
        });
    }
  }

  // general (always labeled «اقتراح عام»)
  out.push(
    {
      kind: "strategy",
      source: "general",
      title: "راعي الموسم السياحي",
      what: "شهور الصيف وإجازات آخر السنة غالبًا الأعلى في السياحة.",
      why: "هدف متساوي على كل الشهور بيبان متأخر في الشهور الهادية ومتقدم في الموسم.",
      action: "استخدم التوزيع الموسمي (من أرقامك لو موجودة، أو الإرشادي) ثم عدّل يدوي.",
    },
    {
      kind: "strategy",
      source: "general",
      title: "وازن بين مجالات العمل",
      what: "الاعتماد على مجال واحد بيزوّد الخطر لو السوق اتغيّر.",
      why: "التنويع بيحمي الإيراد والهامش.",
      action: "وزّع هدف المبيعات والربح على مجالات العمل بنسب واضحة.",
    },
  );
  return out;
}

export const DIM_ADVANCED: PlanDim[] = ["employee", "segment", "customer"];
export const dimWord = (d: PlanDim) => DIM_LABEL[d];
