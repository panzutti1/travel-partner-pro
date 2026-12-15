// «قائمة الدخل» inside «المركز المالي» (owner 2026-12-15, «Income Statement Financial Storytelling Dashboard» + two
// reference images). The SAME data and rules as the «قائمة الدخل» page (`/income-statement`, left as it is):
// `ledger_accounts_list` + `ledger_monthly(from, to, currency)` → `incomeStatement()` in `features/ledger/model.ts`
// (revenue − cost of sales = gross profit; − expenses = net profit). Nothing here computes money another way; this file
// only compares two periods, groups lines for the charts and words what the figures say. Every sentence, alert and
// recommendation comes from a figure computed below — when a figure can't be computed (no previous period, no revenue)
// it says so instead of guessing.
import type { IncomeStatement, PlLine } from "@/features/ledger/model";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

export type IncomePreset = "month" | "quarter" | "year" | "last12";
export const PRESETS: { key: IncomePreset; label: string }[] = [
  { key: "month", label: "شهري" },
  { key: "quarter", label: "ربع سنوي" },
  { key: "year", label: "سنوي" },
  { key: "last12", label: "آخر 12 شهر" },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** the period of a preset, ending today (Cairo day passed in) */
export function presetRange(p: IncomePreset, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  if (p === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (p === "quarter") {
    const qm = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(qm).padStart(2, "0")}-01`, to: today };
  }
  if (p === "year") return { from: `${y}-01-01`, to: today };
  const d = new Date(Date.UTC(y, m - 1 - 11, 1));
  return { from: iso(d), to: today };
}

export function presetOf(from: string, to: string, today: string): IncomePreset | null {
  for (const p of PRESETS) {
    const r = presetRange(p.key, today);
    if (r.from === from && r.to === to) return p.key;
  }
  return null;
}

/** the comparable period: the same number of days right before `from` */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const a = day(from);
  const b = day(to);
  const len = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
  const pto = new Date(a.getTime() - 86_400_000);
  const pfrom = new Date(pto.getTime() - (len - 1) * 86_400_000);
  return { from: iso(pfrom), to: iso(pto) };
}

/** a day `n` months earlier (or later), the day kept inside the month (31 → 30 / 28) */
export function shiftMonths(d: string, n: number): string {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7)) - 1 + n;
  const dd = Number(d.slice(8, 10));
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(dd, last))));
}

/** «الفترة السابقة»: for a preset the same stretch of the month / quarter / year before (1–15 Dec ↔ 1–15 Nov);
 *  for a picked range the same number of days right before it */
export function comparableRange(
  preset: IncomePreset | null,
  from: string,
  to: string,
): { from: string; to: string } {
  const back = preset === "month" ? 1 : preset === "quarter" ? 3 : preset ? 12 : 0;
  if (!back) return previousRange(from, to);
  return { from: shiftMonths(from, -back), to: shiftMonths(to, -back) };
}

export type Totals = {
  revenue: number;
  cost: number;
  expenses: number;
  gross: number;
  net: number;
};
export function totalsOf(pl: IncomeStatement): Totals {
  const sec = (k: string) => pl.sections.find((s) => s.key === k)?.total ?? 0;
  return {
    revenue: pl.revenue,
    cost: sec("cost"),
    expenses: sec("expense"),
    gross: pl.gross,
    net: pl.net,
  };
}

/** % change; null when there is nothing to compare with (no previous figure) */
export function change(prev: number | null | undefined, now: number): number | null {
  if (prev == null || Math.abs(prev) < 0.005) return null;
  return r1(((now - prev) / Math.abs(prev)) * 100);
}
/** share in %, null without a base */
export function ratio(part: number, base: number): number | null {
  return Math.abs(base) < 0.005 ? null : r1((part / base) * 100);
}

/** «more is good» per figure — expenses and costs going up is NOT good (the prompt: don't treat every increase as positive) */
export const GOOD_WHEN_UP: Record<keyof Totals, boolean> = {
  revenue: true,
  gross: true,
  net: true,
  cost: false,
  expenses: false,
};
export type Tone = "good" | "bad" | "flat" | "none";
export function toneOf(key: keyof Totals, pct: number | null): Tone {
  if (pct === null) return "none";
  if (pct === 0) return "flat";
  return pct > 0 === GOOD_WHEN_UP[key] ? "good" : "bad";
}

export type Slice = {
  key: string;
  label: string;
  code: string | null;
  value: number;
  pct: number;
  ids: string[];
};
/** a donut's slices: the biggest accounts, the rest as «أخرى» (negative / zero lines left out of the shares) */
export function slices(lines: readonly PlLine[], max = 4): Slice[] {
  const live = lines.filter((l) => l.amount > 0.004).sort((a, b) => b.amount - a.amount);
  const total = live.reduce((s, l) => s + l.amount, 0);
  if (total <= 0) return [];
  const top = live.length > max + 1 ? live.slice(0, max) : live;
  const rest = live.slice(top.length);
  const out: Slice[] = top.map((l) => ({
    key: l.id,
    label: l.name,
    code: l.code,
    value: r2(l.amount),
    pct: r1((l.amount / total) * 100),
    ids: [l.id],
  }));
  if (rest.length) {
    const v = rest.reduce((s, l) => s + l.amount, 0);
    out.push({
      key: "other",
      label: "أخرى",
      code: null,
      value: r2(v),
      pct: r1((v / total) * 100),
      ids: rest.map((l) => l.id),
    });
  }
  return out;
}

/** month by month: monthly or running (cumulative) */
export function trend(pl: IncomeStatement, cumulative: boolean) {
  const rev = pl.sections.find((s) => s.key === "revenue")?.months ?? [];
  const exp = pl.sections.find((s) => s.key === "expense")?.months ?? [];
  let a = 0;
  let b = 0;
  let c = 0;
  return pl.months.map((m, i) => {
    const rv = rev[i] ?? 0;
    const ex = exp[i] ?? 0;
    const nt = pl.netMonths[i] ?? 0;
    if (cumulative) {
      a += rv;
      b += ex;
      c += nt;
      return { month: m, revenue: r2(a), expenses: r2(b), net: r2(c) };
    }
    return { month: m, revenue: r2(rv), expenses: r2(ex), net: r2(nt) };
  });
}

export type Indicator = {
  key: string;
  label: string;
  now: number | null;
  prev: number | null;
  /** «more is good» */
  upIsGood: boolean;
  how: string;
  /** a growth (not a ratio): shown with a sign */
  growth?: boolean;
};
export function indicators(now: Totals, prev: Totals | null): Indicator[] {
  const p = prev;
  return [
    {
      key: "gross_margin",
      label: "هامش مجمل الربح",
      now: ratio(now.gross, now.revenue),
      prev: p ? ratio(p.gross, p.revenue) : null,
      upIsGood: true,
      how: "مجمل الربح ÷ الإيرادات × 100 (مجمل الربح = الإيرادات − تكلفة المبيعات).",
    },
    {
      key: "net_margin",
      label: "هامش صافي الربح",
      now: ratio(now.net, now.revenue),
      prev: p ? ratio(p.net, p.revenue) : null,
      upIsGood: true,
      how: "صافي الربح ÷ الإيرادات × 100 (صافي الربح = مجمل الربح − المصروفات).",
    },
    {
      key: "expense_ratio",
      label: "نسبة المصروفات إلى الإيرادات",
      now: ratio(now.expenses, now.revenue),
      prev: p ? ratio(p.expenses, p.revenue) : null,
      upIsGood: false,
      how: "المصروفات (من غير تكلفة المبيعات) ÷ الإيرادات × 100.",
    },
    {
      key: "cost_ratio",
      label: "نسبة تكلفة المبيعات إلى الإيرادات",
      now: ratio(now.cost, now.revenue),
      prev: p ? ratio(p.cost, p.revenue) : null,
      upIsGood: false,
      how: "تكلفة المبيعات (الفنادق والنقل والخدمات) ÷ الإيرادات × 100.",
    },
    {
      key: "revenue_growth",
      label: "نمو الإيرادات",
      now: p ? change(p.revenue, now.revenue) : null,
      prev: null,
      upIsGood: true,
      growth: true,
      how: "(إيرادات الفترة − إيرادات الفترة السابقة) ÷ إيرادات الفترة السابقة × 100.",
    },
    {
      key: "expense_growth",
      label: "نمو المصروفات",
      now: p ? change(p.expenses, now.expenses) : null,
      prev: null,
      upIsGood: false,
      growth: true,
      how: "(مصروفات الفترة − مصروفات الفترة السابقة) ÷ مصروفات الفترة السابقة × 100.",
    },
    {
      key: "net_growth",
      label: "نمو صافي الربح",
      now: p ? change(p.net, now.net) : null,
      prev: null,
      upIsGood: true,
      growth: true,
      how: "(صافي ربح الفترة − صافي ربح الفترة السابقة) ÷ |صافي ربح الفترة السابقة| × 100.",
    },
  ];
}

export const short = (v: number) => {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  if (a >= 1_000_000) return `${s}${r1(a / 1_000_000)}M`;
  if (a >= 1_000) return `${s}${r1(a / 1_000)}K`;
  return `${s}${Math.round(a)}`;
};
const pctTxt = (p: number) => `${p > 0 ? "+" : ""}${p}%`;

/** «الخلاصة التنفيذية»: what we earned, spent, kept, and whether it got better */
export function summary(now: Totals, prev: Totals | null, money: (v: number) => string): string {
  if (Math.abs(now.revenue) < 0.005 && Math.abs(now.cost) < 0.005 && Math.abs(now.expenses) < 0.005)
    return "مفيش قيود إيرادات أو مصروفات في الفترة دي.";
  const margin = ratio(now.net, now.revenue);
  const parts = [
    `حققت الشركة إيرادات بقيمة ${money(now.revenue)}، وتكلفة مبيعات ${money(now.cost)}، ومصروفات ${money(now.expenses)}،`,
    now.net >= 0
      ? `فكان صافي الربح ${money(now.net)}${margin !== null ? ` بهامش ${margin}%` : ""}.`
      : `فكانت النتيجة خسارة صافية ${money(-now.net)}.`,
  ];
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  const nc = prev ? change(prev.net, now.net) : null;
  if (rc !== null || nc !== null) {
    const bits: string[] = [];
    if (rc !== null) bits.push(`الإيرادات ${rc >= 0 ? "زادت" : "قلت"} ${Math.abs(rc)}%`);
    if (nc !== null) bits.push(`وصافي الربح ${nc >= 0 ? "زاد" : "قل"} ${Math.abs(nc)}%`);
    parts.push(`مقارنة بالفترة السابقة: ${bits.join(" ")}.`);
  } else {
    parts.push("مفيش قيود في الفترة السابقة للمقارنة.");
  }
  return parts.join(" ");
}

export type Alert = {
  level: "critical" | "warning" | "info";
  title: string;
  text: string;
  /** what opens when pressed */
  target?: "revenue" | "expense" | "cost";
};
/** «تنبيهات مهمة»: each only when its own calculation says so */
export function alerts(now: Totals, prev: Totals | null, rev: Slice[], exp: Slice[]): Alert[] {
  const out: Alert[] = [];
  const margin = ratio(now.net, now.revenue);
  if (now.net < -0.004)
    out.push({
      level: "critical",
      title: "الفترة دي خسارة",
      text: `صافي الربح ${short(now.net)} — المصروفات وتكلفة المبيعات أكبر من الإيرادات.`,
      target: "expense",
    });
  const ec = prev ? change(prev.expenses, now.expenses) : null;
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  if (ec !== null && ec >= 10)
    out.push({
      level: rc !== null && ec > rc ? "critical" : "warning",
      title: "ارتفاع المصروفات التشغيلية",
      text: `زادت المصروفات ${pctTxt(ec)} مقارنة بالفترة السابقة${rc !== null ? ` والإيرادات ${pctTxt(rc)}` : ""}.`,
      target: "expense",
    });
  if (rc !== null && rc <= -10)
    out.push({
      level: "warning",
      title: "انخفاض الإيرادات",
      text: `الإيرادات قلت ${pctTxt(rc)} مقارنة بالفترة السابقة.`,
      target: "revenue",
    });
  if (margin !== null && now.net >= 0 && margin < 5)
    out.push({
      level: "warning",
      title: "انخفاض هامش الربح",
      text: `هامش صافي الربح ${margin}% وهو أقل من 5%.`,
      target: "expense",
    });
  const topRev = rev[0];
  if (topRev && topRev.key !== "other" && topRev.pct >= 80 && rev.length > 1)
    out.push({
      level: "info",
      title: "الاعتماد على مصدر إيراد واحد",
      text: `${topRev.label} = ${topRev.pct}% من الإيرادات.`,
      target: "revenue",
    });
  const topExp = exp[0];
  if (topExp && topExp.key !== "other" && topExp.pct >= 60 && exp.length > 1)
    out.push({
      level: "info",
      title: "تركز المصروفات في بند واحد",
      text: `${topExp.label} = ${topExp.pct}% من المصروفات.`,
      target: "expense",
    });
  return out;
}

export type Insight = { icon: "revenue" | "expense" | "profit" | "growth"; text: string };
/** «أبرز الاستنتاجات»: what the charts show, from the figures only */
export function insights(now: Totals, prev: Totals | null, rev: Slice[], exp: Slice[]): Insight[] {
  const out: Insight[] = [];
  const nc = prev ? change(prev.net, now.net) : null;
  const ec = prev ? change(prev.expenses, now.expenses) : null;
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  if (nc !== null)
    out.push({
      icon: "profit",
      text:
        nc >= 0
          ? `صافي الربح ارتفع ${pctTxt(nc)}${ec !== null && ec > 0 ? ` رغم زيادة المصروفات (${pctTxt(ec)})` : ""}.`
          : `صافي الربح قل ${pctTxt(nc)} عن الفترة السابقة.`,
    });
  else if (now.revenue > 0)
    out.push({
      icon: "profit",
      text: `صافي الربح ${short(now.net)} = ${ratio(now.net, now.revenue)}% من الإيرادات.`,
    });
  const te = exp[0];
  if (te)
    out.push({
      icon: "expense",
      text: `المصروفات بتتركز في ${te.label} (${te.pct}% من إجمالي المصروفات).`,
    });
  const tr = rev[0];
  if (rc !== null)
    out.push({
      icon: "growth",
      text:
        rc >= 0
          ? `نمو في الإيرادات (${pctTxt(rc)})${ec !== null ? (ec > rc ? " — بس المصروفات بتزيد أسرع منها" : " أسرع من نمو المصروفات") : ""}.`
          : `الإيرادات قلت ${pctTxt(rc)} عن الفترة السابقة.`,
    });
  else if (tr) out.push({ icon: "revenue", text: `أكبر مصدر إيرادات: ${tr.label} (${tr.pct}%).` });
  return out.slice(0, 3);
}

/** «توصيات مقترحة»: suggestions (not facts), each tied to a pattern found above */
export function recommendations(
  now: Totals,
  prev: Totals | null,
  rev: Slice[],
  exp: Slice[],
): string[] {
  const out: string[] = [];
  const te = exp[0];
  if (te && te.pct >= 40)
    out.push(`مراجعة بند «${te.label}» (${te.pct}% من المصروفات) للبحث عن فرص ترشيد.`);
  const ec = prev ? change(prev.expenses, now.expenses) : null;
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  if (ec !== null && rc !== null && ec > rc)
    out.push("متابعة المصروفات اللي بتزيد أسرع من الإيرادات ووضع سقف شهري ليها.");
  const cr = ratio(now.cost, now.revenue);
  const pcr = prev ? ratio(prev.cost, prev.revenue) : null;
  if (cr !== null && pcr !== null && cr > pcr)
    out.push(
      `مراجعة أسعار الشراء من الموردين: تكلفة المبيعات بقت ${cr}% من الإيرادات بدل ${pcr}%.`,
    );
  const margin = ratio(now.net, now.revenue);
  if (margin !== null && margin < 5)
    out.push("استهداف هامش صافي ربح لا يقل عن 5% في الفترة القادمة.");
  const tr = rev[0];
  if (tr && tr.key !== "other" && tr.pct >= 80 && rev.length > 1)
    out.push(`تنويع مصادر الإيراد — «${tr.label}» لوحده ${tr.pct}% من الإيرادات.`);
  if (exp.some((s) => /تسويق/.test(s.label)))
    out.push("قياس العائد من مصروفات التسويق والإعلانات مقابل الحجوزات اللي جات منها.");
  return out.slice(0, 4);
}
