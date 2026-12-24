// «المركز المالي» — the breakdown under the three cards (owner 2026-12-15, «Valley X Financial Center — Exact UI/UX
// Redesign»). Pure helpers: the lines of the cards grouped for the doughnuts, the waterfall, the insights, the accounts
// table and the history filter. Every figure is the cards' own (`company_position.now`); nothing is recomputed here.
import type { PositionNow, PositionPoint } from "./api";
import { changePct, r2 } from "./model";

export type Side = "asset" | "liability";
export type GroupKey = "suppliers" | "customers" | "cash" | "staff" | "partner";
export type ItemKey =
  | "insurance"
  | "sup_free"
  | "sup_advance"
  | "suppliers_held"
  | "customers_opening"
  | "customers"
  | "cash"
  | "custody_asset"
  | "customers_credit"
  | "customers_prepaid"
  | "suppliers_owed"
  | "suppliers_opening"
  | "salaries"
  | "taxes"
  | "custody_liability"
  | "partner_loan";

export type Item = {
  key: ItemKey;
  side: Side;
  group: GroupKey;
  label: string;
  /** the general-ledger code when the line is a ledger account; null for sub-ledger lines (customers / suppliers) */
  code: string | null;
  value: number;
  /** how the line is calculated, in the owner's words */
  how: string;
};
export type Group = {
  key: GroupKey;
  side: Side;
  label: string;
  short: string;
  color: string;
  total: number;
  items: Item[];
};

/** the design's colours: purple / blue / green for assets, red / orange / amber for liabilities */
export const COLORS = {
  "asset:suppliers": "#8B5CF6",
  "asset:customers": "#3B82F6",
  "asset:cash": "#10B981",
  "liability:customers": "#EF4444",
  "liability:suppliers": "#F97316",
  "liability:staff": "#F59E0B",
  "liability:partner": "#BE185D",
  net: "#1D4ED8",
} as const;

const n = (v: unknown) => r2(Number(v ?? 0));

/** every line of the two cards, zero lines included (the table hides them) */
export function items(now: PositionNow): Item[] {
  const a = now.assets;
  const l = now.liabilities;
  const s = now.suppliers_split;
  const sup: Item[] = s
    ? [
        {
          key: "insurance",
          side: "asset",
          group: "suppliers",
          label: "تأمين لدى الموردين",
          code: null,
          value: n(s.insurance),
          how: "التأمين اللي دفعناه للموردين ولسه ما اتخصمش من حجز — زي صفحة المورد.",
        },
        {
          key: "sup_free",
          side: "asset",
          group: "suppliers",
          label: "رصيد حر لدى الموردين",
          code: null,
          value: n(s.free),
          how: "فلوس دفعناها للمورد ومش متخصصة على حجز ولا تأمين.",
        },
        {
          key: "sup_advance",
          side: "asset",
          group: "suppliers",
          label: "مقدم دفعناه على حجز لم يبدأ",
          code: null,
          value: n(s.advance),
          how: "اللي دفعناه للمورد على حجوزات لسه ما بدأتش، بعد خصم اللي علينا له — زي صفحة المورد.",
        },
      ]
    : [
        {
          key: "suppliers_held",
          side: "asset",
          group: "suppliers",
          label: "تأمين ورصيد ومقدم لدى الموردين",
          code: null,
          value: n(a.suppliers_held),
          how: "التأمين والرصيد والمقدم اللي عند الموردين — زي صفحة المورد.",
        },
      ];
  return [
    ...sup,
    {
      key: "customers_opening",
      side: "asset",
      group: "customers",
      label: "مديونيات العملاء (رصيد افتتاحي وإضافات)",
      code: null,
      value: n(a.customers_opening),
      how: "الأرصدة الافتتاحية والإضافات المسجلة على العملاء ولسه ما اتلغتش.",
    },
    {
      key: "customers",
      side: "asset",
      group: "customers",
      label: "باقي على العملاء في حجوزات بدأت",
      code: null,
      value: n(a.customers),
      how: "سعر البيع − المدفوع − المتفق يتدفع عند المورد، على الحجوزات اللي بدأ تنفيذها بس.",
    },
    {
      key: "cash",
      side: "asset",
      group: "cash",
      label: "البنوك والخزائن والمحافظ",
      code: "1110 · 1120 · 1130",
      value: n(a.cash),
      how: "رصيد الخزن والبنوك والمحافظ من الدفاتر، من غير التحويلات اللي لسه الحسابات ما أكدتهاش.",
    },
    {
      key: "custody_asset",
      side: "asset",
      group: "cash",
      label: "عهد وسلف عند الموظفين",
      code: "1250",
      value: n(a.custody),
      how: "رصيد حساب سلف وعهد الموظفين (مدين) من الدفاتر.",
    },
    {
      key: "customers_credit",
      side: "liability",
      group: "customers",
      label: "أرصدة عملاء حرة لدى الشركة",
      code: null,
      value: n(l.customers_credit),
      how: "فلوس العملاء المؤكدة اللي لسه ما اتخصمتش على حجز (التحويلات اللي لسه ما اتأكدتش مش محسوبة).",
    },
    {
      key: "customers_prepaid",
      side: "liability",
      group: "customers",
      label: "مقدمات عملاء على حجوزات لم تبدأ",
      code: null,
      value: n(l.customers_prepaid),
      how: "اللي العملاء دفعوه على حجوزات لسه ما بدأتش — علينا لحد ما التنفيذ يبدأ.",
    },
    {
      key: "suppliers_owed",
      side: "liability",
      group: "suppliers",
      label: "مستحقات للموردين",
      code: null,
      value: n(l.suppliers_owed),
      how: "اللي علينا للمورد على الحجوزات اللي بدأت ورصيده الافتتاحي — زي صفحة المورد.",
    },
    {
      key: "suppliers_opening",
      side: "liability",
      group: "suppliers",
      label: "رصيد افتتاحي للموردين",
      code: null,
      value: n(l.suppliers_opening),
      how: "داخل في مستحقات الموردين (زي صفحة المورد).",
    },
    {
      key: "salaries",
      side: "liability",
      group: "staff",
      label: "مرتبات مستحقة",
      code: "2300",
      value: n(l.salaries),
      how: "رصيد حساب المرتبات المستحقة من الدفاتر.",
    },
    {
      key: "taxes",
      side: "liability",
      group: "staff",
      label: "ضرائب مستحقة",
      code: "2200 · 2210",
      value: n(l.taxes),
      how: "رصيد الضرائب المستحقة وأمانات خصم 3% اللي لسه ما اتوردتش، من الدفاتر.",
    },
    {
      key: "custody_liability",
      side: "liability",
      group: "staff",
      label: "عهد علينا للموظفين",
      code: "1250",
      value: n(l.custody),
      how: "رصيد حساب سلف وعهد الموظفين (دائن) من الدفاتر.",
    },
    {
      key: "partner_loan",
      side: "liability",
      group: "partner",
      label: "قرض من الشريك (مستر عاطف)",
      code: "2501",
      value: n(l.partner_loan),
      how: "كل اللي مستر عاطف دفعه من حسابه للشركة أو بالنيابة عنها، ناقص اللي الشركة سددتهوله — من الدفاتر.",
    },
  ];
}

const GROUP_DEF: { side: Side; key: GroupKey; label: string; short: string }[] = [
  { side: "asset", key: "suppliers", label: "أرصدة لدى الموردين", short: "أرصدة الموردين" },
  { side: "asset", key: "customers", label: "أرصدة لدى العملاء", short: "أرصدة العملاء" },
  { side: "asset", key: "cash", label: "البنوك والخزائن", short: "البنوك والخزائن" },
  {
    side: "liability",
    key: "customers",
    label: "أرصدة عملاء لدى الشركة",
    short: "التزامات العملاء",
  },
  { side: "liability", key: "suppliers", label: "مستحقات للموردين", short: "مستحقات الموردين" },
  { side: "liability", key: "staff", label: "المرتبات والضرائب", short: "المرتبات والضرائب" },
  { side: "liability", key: "partner", label: "قرض من الشريك", short: "قرض الشريك" },
];

/** the three groups of one side, in the design's fixed order (zero groups kept so the legend stays the same,
 *  except the partner's loan: shown only while the company owes him) */
export function groups(now: PositionNow, side: Side): Group[] {
  const all = items(now);
  return GROUP_DEF.filter((g) => g.side === side)
    .map((g) => {
      const its = all.filter((x) => x.side === side && x.group === g.key);
      return {
        ...g,
        color: COLORS[`${side}:${g.key}` as keyof typeof COLORS],
        total: r2(its.reduce((s, x) => s + x.value, 0)),
        items: its,
      };
    })
    .filter((g) => g.key !== "partner" || Math.abs(g.total) > 0.004);
}

export const totalOf = (gs: { total: number }[]) => r2(gs.reduce((s, g) => s + g.total, 0));

/** share in % with one decimal; 0 when the total is 0 */
export const pctOf = (v: number, total: number) =>
  Math.abs(total) < 0.005 ? 0 : Math.round((v / total) * 1000) / 10;

/** reconciliation of a breakdown with its card: null when they agree to the piastre */
export function mismatch(parts: number, card: number): number | null {
  const d = r2(parts - card);
  return Math.abs(d) < 0.01 ? null : d;
}

export type WaterStep = {
  key: string;
  label: string;
  base: number;
  value: number;
  /** signed amount of the step (assets +, liabilities −, net = the net) */
  amount: number;
  after: number;
  kind: "up" | "down" | "total";
  color: string;
  side?: Side;
  group?: GroupKey;
};

/** the waterfall in the design's order: supplier, customer and cash assets up, then the liabilities down, then the net */
export function waterfall(now: PositionNow): WaterStep[] {
  const steps: WaterStep[] = [];
  let run = 0;
  const push = (g: Group) => {
    const amount = g.side === "asset" ? g.total : -g.total;
    const after = r2(run + amount);
    steps.push({
      key: `${g.side}:${g.key}`,
      label: g.short,
      base: Math.min(run, after),
      value: Math.abs(amount),
      amount,
      after,
      kind: amount >= 0 ? "up" : "down",
      color: g.color,
      side: g.side,
      group: g.key,
    });
    run = after;
  };
  groups(now, "asset").forEach(push);
  groups(now, "liability").forEach(push);
  steps.push({
    key: "net",
    label: "الصافي",
    base: Math.min(0, run),
    value: Math.abs(run),
    amount: run,
    after: run,
    kind: "total",
    color: run < 0 ? "#DC2626" : COLORS.net,
  });
  return steps;
}

export const short = (v: number) => {
  const a = Math.abs(v);
  const s =
    a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0);
  return v < 0 ? `(${s})` : s;
};
const fmtPct = (p: number) => `${p % 1 === 0 ? p.toFixed(0) : p.toFixed(1)}%`;

/** observations for the banner, every one from the cards' figures */
export function insights(now: PositionNow): string[] {
  const ag = groups(now, "asset");
  const lg = groups(now, "liability");
  const ta = totalOf(ag);
  const tl = totalOf(lg);
  const g = (gs: Group[], k: GroupKey) => gs.find((x) => x.key === k)?.total ?? 0;
  const out: string[] = [];
  if (ta > 0) {
    out.push(
      `${fmtPct(pctOf(g(ag, "suppliers"), ta))} من أصول الشركة (${short(g(ag, "suppliers"))} جنيه) أرصدة لدى الموردين، و${fmtPct(pctOf(g(ag, "customers"), ta))} لدى العملاء، بينما البنوك والخزائن ${fmtPct(pctOf(g(ag, "cash"), ta))} فقط.`,
    );
    out.push(
      `الكاش المتاح في البنوك والخزائن ${short(now.assets.cash)} جنيه = ${fmtPct(pctOf(now.assets.cash, ta))} من إجمالي الأصول (${short(ta)}).`,
    );
  }
  if (tl > 0) {
    const top = [...lg].sort((x, y) => y.total - x.total)[0]!;
    out.push(
      `أكبر بند في الالتزامات: ${top.label} ${short(top.total)} جنيه (${fmtPct(pctOf(top.total, tl))} من إجمالي الخصوم).`,
    );
    if (now.assets.cash > 0)
      out.push(
        `الكاش المتاح يغطي ${fmtPct(pctOf(now.assets.cash, tl))} من إجمالي الالتزامات (${short(tl)}).`,
      );
  }
  return out;
}

/** the note under a doughnut: how much of the side is the biggest group(s) */
export function assetNote(now: PositionNow): string {
  const ag = groups(now, "asset");
  const ta = totalOf(ag);
  const nonCash = r2(ta - (ag.find((x) => x.key === "cash")?.total ?? 0));
  return `إجمالي الأصول لا يعني توفر المبلغ نقدًا، حيث إن ${fmtPct(pctOf(nonCash, ta))} منها أرصدة لدى العملاء والموردين مرتبطة بحجوزات ومعاملات جارية.`;
}
export function liabilityNote(now: PositionNow): string {
  const lg = groups(now, "liability");
  const tl = totalOf(lg);
  const top = [...lg].sort((x, y) => y.total - x.total)[0];
  if (!top || tl <= 0) return "مفيش التزامات مسجلة.";
  const why =
    top.key === "customers"
      ? "مثل مقدمات وتسويات لحجوزات مستقبلية."
      : top.key === "suppliers"
        ? "على حجوزات بدأ تنفيذها."
        : top.key === "partner"
          ? "لازم الشركة تسدده."
          : "حسب الدفاتر.";
  return `معظم التزامات الشركة (${fmtPct(pctOf(top.total, tl))}) عبارة عن ${top.label} ${why}`;
}

export type Range = { kind: "30" | "90" | "180" } | { kind: "custom"; from: string; to: string };

/** the history points of the chosen range (only real days of the series — nothing filled in) */
export function inRange(
  series: readonly PositionPoint[],
  today: string,
  r: Range,
): PositionPoint[] {
  const sorted = [...series].sort((a, b) => a.day.localeCompare(b.day));
  if (r.kind === "custom") return sorted.filter((p) => p.day >= r.from && p.day <= r.to);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (Number(r.kind) - 1));
  const from = d.toISOString().slice(0, 10);
  return sorted.filter((p) => p.day >= from && p.day <= today);
}

/** change of the cards against the last day of the month before (null when there is no month before) */
export function monthChange(
  series: readonly PositionPoint[],
  today: string,
  key: "assets" | "liabilities" | "net",
) {
  const sorted = [...series].sort((a, b) => a.day.localeCompare(b.day));
  const last = sorted.at(-1);
  const prev = [...sorted].reverse().find((p) => p.day.slice(0, 7) < today.slice(0, 7));
  if (!last || !prev) return { pct: null as number | null, delta: 0, since: null as string | null };
  return {
    pct: changePct(prev[key], last[key]),
    delta: r2(last[key] - prev[key]),
    since: prev.day,
  };
}

/** the accounts table: search (item, code), type filter, then pages */
export function tableRows(all: Item[], q: string, type: Side | "all") {
  const needle = q.trim().toLowerCase();
  return all.filter(
    (x) =>
      Math.abs(x.value) > 0.004 &&
      (type === "all" || x.side === type) &&
      (needle === "" ||
        x.label.toLowerCase().includes(needle) ||
        (x.code ?? "").toLowerCase().includes(needle)),
  );
}
