// «المركز المالي» as a story (owner 2026-12-15): under the three cards the page answers, in order,
// «عندنا إيه؟» (what makes the assets), «علينا إيه؟» (what makes the liabilities), «يعني فاضل لنا كام؟» (a bridge from
// the assets to the net) and «اتحركنا إزاي؟» (the three by month). Pure helpers only — the numbers are the cards' own.
import type { PositionLiabilities, PositionNow, PositionPoint } from "./api";
import { changePct, r2 } from "./model";

export type FamilyKey = "cash" | "customers" | "suppliers" | "staff";
export type StoryItem = { key: string; label: string; value: number };
export type Family = {
  key: FamilyKey;
  side: "asset" | "liability";
  label: string;
  color: string;
  total: number;
  items: StoryItem[];
};

/** one colour per family, the same in every chart (liabilities in reds / ambers) */
export const FAMILY_COLORS: Record<`${"asset" | "liability"}:${FamilyKey}`, string> = {
  "asset:cash": "#10B981",
  "asset:customers": "#3B82F6",
  "asset:suppliers": "#8B5CF6",
  "asset:staff": "#14B8A6",
  "liability:customers": "#EF4444",
  "liability:suppliers": "#F97316",
  "liability:staff": "#F59E0B",
  "liability:cash": "#EF4444",
};

function family(key: FamilyKey, side: Family["side"], label: string, items: StoryItem[]): Family {
  const kept = items
    .map((x) => ({ ...x, value: r2(Number(x.value || 0)) }))
    .filter((x) => Math.abs(x.value) > 0.004)
    .sort((a, b) => b.value - a.value);
  return {
    key,
    side,
    label,
    color: FAMILY_COLORS[`${side}:${key}`],
    total: r2(kept.reduce((s, x) => s + x.value, 0)),
    items: kept,
  };
}

/** what the company owns, in three families, biggest first (empty families dropped) */
export function assetFamilies(now: PositionNow): Family[] {
  const a = now.assets;
  const split = now.suppliers_split;
  const supplierItems: StoryItem[] = split
    ? [
        { key: "insurance", label: "تأمين عند الموردين", value: split.insurance },
        { key: "free", label: "رصيد حر عند الموردين", value: split.free },
        { key: "advance", label: "مقدم على حجوزات لسه ما بدأتش", value: split.advance },
      ]
    : [{ key: "suppliers_held", label: "تأمين ورصيد ومقدم عند الموردين", value: a.suppliers_held }];
  return [
    family("cash", "asset", "كاش في إيدينا", [
      { key: "cash", label: "البنوك والخزن", value: a.cash },
      { key: "custody", label: "عهد وسلف عند الموظفين", value: a.custody },
    ]),
    family("customers", "asset", "فلوس لينا عند العملاء", [
      { key: "customers", label: "باقي على حجوزات بدأت", value: a.customers },
      { key: "customers_opening", label: "رصيد افتتاحي وإضافات", value: a.customers_opening },
    ]),
    family("suppliers", "asset", "فلوس لينا عند الموردين", supplierItems),
  ]
    .filter((f) => f.items.length > 0)
    .sort((x, y) => y.total - x.total);
}

/** what the company owes, in three families, biggest first (empty families dropped) */
export function liabilityFamilies(now: PositionNow): Family[] {
  const l: PositionLiabilities = now.liabilities;
  return [
    family("customers", "liability", "علينا للعملاء", [
      { key: "customers_credit", label: "رصيدهم الحر عندنا", value: l.customers_credit },
      {
        key: "customers_prepaid",
        label: "مقدم على حجوزات لسه ما بدأتش",
        value: l.customers_prepaid ?? 0,
      },
    ]),
    family("suppliers", "liability", "علينا للموردين", [
      { key: "suppliers_owed", label: "مستحق للموردين", value: l.suppliers_owed },
      { key: "suppliers_opening", label: "رصيد افتتاحي وإضافات", value: l.suppliers_opening },
    ]),
    family("staff", "liability", "مرتبات وضرايب وعهد", [
      { key: "salaries", label: "مرتبات مستحقة", value: l.salaries },
      { key: "taxes", label: "ضرايب مستحقة", value: l.taxes },
      { key: "custody", label: "عهد علينا للموظفين", value: l.custody },
    ]),
  ]
    .filter((f) => f.items.length > 0)
    .sort((x, y) => y.total - x.total);
}

/** share of a value in a total, in whole %, 0 when the total is 0 */
export const share = (v: number, total: number) =>
  Math.abs(total) < 0.005 ? 0 : Math.round((v / total) * 100);

export type BridgeStep = {
  label: string;
  /** invisible part under the bar */
  base: number;
  /** the visible bar */
  value: number;
  kind: "up" | "down" | "total";
  color: string;
  /** the running figure after this step */
  after: number;
};

/** waterfall: from 0, every asset family goes up, every liability family comes down, and the last bar is the net */
export function bridge(assets: Family[], liabilities: Family[]): BridgeStep[] {
  let run = 0;
  const steps: BridgeStep[] = [];
  for (const f of assets) {
    steps.push({
      label: f.label,
      base: Math.min(run, run + f.total),
      value: Math.abs(f.total),
      kind: "up",
      color: f.color,
      after: r2(run + f.total),
    });
    run = r2(run + f.total);
  }
  for (const f of liabilities) {
    steps.push({
      label: f.label,
      base: Math.min(run, run - f.total),
      value: Math.abs(f.total),
      kind: "down",
      color: f.color,
      after: r2(run - f.total),
    });
    run = r2(run - f.total);
  }
  steps.push({
    label: "الصافي",
    base: Math.min(0, run),
    value: Math.abs(run),
    kind: "total",
    color: run < 0 ? "#EF4444" : "#3B82F6",
    after: run,
  });
  return steps;
}

const MONTHS = [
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

export type MonthPoint = PositionPoint & { label: string; partial: boolean };

/** one point per month = its last day in the series; the current month is «لحد النهارده» */
export function monthPoints(series: readonly PositionPoint[], today: string): MonthPoint[] {
  const last = new Map<string, PositionPoint>();
  for (const p of [...series].sort((a, b) => a.day.localeCompare(b.day)))
    last.set(p.day.slice(0, 7), p);
  return [...last.entries()].map(([ym, p]) => {
    const partial = ym === today.slice(0, 7);
    const name = `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;
    return { ...p, label: partial ? `${name} (لحد النهارده)` : name, partial };
  });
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

const short = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(1)}M`
    : Math.abs(v) >= 1e3
      ? `${Math.round(v / 1e3)}K`
      : String(Math.round(v));

/** the one sentence on top: the net, the cash in hand, and where most of the assets sit */
export function headline(assets: Family[], liabilities: Family[]): string {
  const ta = assets.reduce((s, f) => s + f.total, 0);
  const tl = liabilities.reduce((s, f) => s + f.total, 0);
  const net = r2(ta - tl);
  const cash = assets.find((f) => f.key === "cash")?.total ?? 0;
  const top = [...assets].sort((x, y) => y.total - x.total)[0];
  const parts = [`صافينا ${short(net)} جنيه`, `الكاش اللي في إيدينا ${short(cash)}`];
  if (top && top.key !== "cash")
    parts.push(`و${share(top.total, ta)}% من أصولنا ${top.label.replace("فلوس لينا ", "")}`);
  return parts.join(" — ") + ".";
}
