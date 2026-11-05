// «الأصول الثابتة والإهلاك»: pure helpers (no React, no Supabase). The server is the source of truth; these
// mirror its straight-line rules for form previews only.

export type AssetStatus = "active" | "disposed" | "cancelled";
export type Asset = {
  id: string;
  code: string;
  name: string;
  account_id: string;
  category: string;
  account_code: string;
  cost: number;
  salvage: number;
  life_months: number;
  in_service: string;
  source: "purchase" | "opening";
  document_ref: string | null;
  document_status: string | null;
  opening_accum: number;
  opening_as_of: string | null;
  accum: number;
  book_value: number;
  last_month: string | null;
  next_amount: number;
  ends_on: string;
  serial: string;
  location: string;
  custodian_id: string | null;
  custodian: string | null;
  notes: string;
  status: AssetStatus;
  disposed_on: string | null;
  disposal_reason: string;
  sale_price?: number | null;
  sale_ref?: string | null;
};
export type AssetClass = { account_id: string; code: string; name: string; life_months: number };
export type Unregistered = {
  id: string;
  ref: string;
  date: string;
  amount: number;
  account_id: string;
  category: string;
  payee: string;
  notes: string;
};
export type DepMonth = { month: string; amount: number; assets: number; entry_ref: string | null };
export type Overview = {
  today: string;
  can_manage: boolean;
  assets: Asset[];
  classes: AssetClass[];
  unregistered: Unregistered[];
  months: DepMonth[];
  staff: { id: string; name: string }[];
};
export type ScheduleRow = {
  month: string;
  amount: number;
  posted: boolean;
  entry_ref: string | null;
  kind: "month" | "reversal";
};

export const STATUS_LABEL: Record<AssetStatus, string> = {
  active: "شغال",
  disposed: "اتشال",
  cancelled: "الشراء اتلغى",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Whole months from one date's month to another's (same month = 0). */
export function monthsBetween(from: string, to: string) {
  const [fy, fm] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm);
}

/** «3 سنين», «سنة ونص», «18 شهر». */
export function lifeLabel(months: number) {
  if (months % 12 === 0) {
    const y = months / 12;
    return y === 1 ? "سنة" : y === 2 ? "سنتين" : y <= 10 ? `${y} سنين` : `${y} سنة`;
  }
  if (months === 18) return "سنة ونص";
  return `${months} شهر`;
}

/** Straight-line monthly depreciation of a new asset. */
export function monthlyAmount(cost: number, salvage: number, life: number) {
  if (!(cost > 0) || !(life > 0) || salvage >= cost) return 0;
  return r2((cost - Math.max(salvage, 0)) / life);
}

/** Last day of the month before `today` (the date an old asset's past depreciation is counted to). */
export function lastMonthEnd(today: string) {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1, 0));
  return d.toISOString().slice(0, 10);
}

/** An old asset: depreciation from its purchase month through the end of last month (server: fa_auto_accum). */
export function autoAccum(
  cost: number,
  salvage: number,
  life: number,
  inService: string,
  today: string,
) {
  if (!(cost > 0) || !(life > 0) || !inService || salvage >= cost) return 0;
  const asOf = lastMonthEnd(today);
  if (inService > asOf) return 0;
  const used = Math.max(monthsBetween(inService, asOf) + 1, 0);
  return r2((cost - Math.max(salvage, 0)) * Math.min(1, used / life));
}

/** Months left to depreciate for an old asset after the past ones. */
export function monthsLeft(life: number, inService: string, today: string) {
  const asOf = lastMonthEnd(today);
  if (!inService || inService > asOf) return life;
  return Math.max(life - (monthsBetween(inService, asOf) + 1), 0);
}

/** Summary cards: active assets only. */
export function totals(assets: readonly Asset[]) {
  const t = { count: 0, cost: 0, accum: 0, book: 0, monthly: 0 };
  for (const a of assets) {
    if (a.status !== "active") continue;
    t.count += 1;
    t.cost += a.cost;
    t.accum += a.accum;
    t.book += a.book_value;
    t.monthly += a.next_amount;
  }
  return {
    count: t.count,
    cost: r2(t.cost),
    accum: r2(t.accum),
    book: r2(t.book),
    monthly: r2(t.monthly),
  };
}

/** Share of the depreciable amount already depreciated (0..1), for the progress bar. */
export function usedShare(a: Pick<Asset, "cost" | "salvage" | "accum">) {
  const base = a.cost - a.salvage;
  return base > 0 ? Math.min(1, Math.max(0, a.accum / base)) : 1;
}
