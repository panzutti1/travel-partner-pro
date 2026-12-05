// «إيرادات أخرى»: pure helpers (no React, no Supabase).

export type IncomeRow = {
  id: string;
  ref: string;
  date: string;
  amount: number;
  currency: string;
  status: "posted" | "reversed";
  account_id: string;
  account: string;
  cash: string;
  cost_center: string | null;
  payer: string;
  notes: string;
  receipt_path: string;
  /** the asset code when this is the money of an asset sale */
  asset: string | null;
};
export type IncomeList = {
  can_manage: boolean;
  rows: IncomeRow[];
  accounts: { id: string; code: string; name: string }[];
  cost_centers: { id: string; name: string }[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Totals per currency of what is still on the books (reversed documents left out). */
export function incomeTotals(rows: readonly IncomeRow[]) {
  const by: Record<string, number> = {};
  for (const r of rows)
    if (r.status === "posted") by[r.currency] = r2((by[r.currency] ?? 0) + r.amount);
  return by;
}

/** Totals per revenue account in one currency, biggest first. */
export function byAccount(rows: readonly IncomeRow[], currency: string) {
  const m = new Map<string, number>();
  for (const r of rows)
    if (r.status === "posted" && r.currency === currency)
      m.set(r.account, r2((m.get(r.account) ?? 0) + r.amount));
  return [...m.entries()]
    .map(([account, amount]) => ({ account, amount }))
    .sort((a, b) => b.amount - a.amount);
}

// ---------------------------------------------------------------- the page (owner 2026-12-05, same look as «إيصالات استلام نقدية»)

export type IncomeFilters = { item: string; cash: string; ref: string; payer: string; center: string };
export const NO_INCOME_FILTERS: IncomeFilters = { item: "", cash: "", ref: "", payer: "", center: "" };

const fold = (s: string | null | undefined) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();

export function filterIncome(rows: readonly IncomeRow[], f: IncomeFilters) {
  const ref = fold(f.ref);
  const payer = fold(f.payer);
  return rows.filter(
    (r) =>
      (!f.item || r.account === f.item) &&
      (!f.cash || r.cash === f.cash) &&
      (!f.center || r.cost_center === f.center) &&
      (!ref || fold(r.ref).includes(ref) || fold(r.asset).includes(ref)) &&
      (!payer || [r.payer, r.notes].some((v) => fold(v).includes(payer))),
  );
}

export type IncomeKpis = {
  total: Record<string, number>;
  count: number;
  avg: Record<string, number>;
  /** the revenue item with the most money (EGP), with its share */
  top: { item: string; amount: number; share: number } | null;
  cancelled: number;
};
export function incomeKpis(rows: readonly IncomeRow[]): IncomeKpis {
  const live = rows.filter((r) => r.status === "posted");
  const total = incomeTotals(live);
  const counts: Record<string, number> = {};
  for (const r of live) counts[r.currency] = (counts[r.currency] ?? 0) + 1;
  const avg: Record<string, number> = {};
  for (const [c, v] of Object.entries(total)) avg[c] = r2(v / counts[c]!);
  const first = byAccount(live, "EGP")[0];
  const top =
    first && total.EGP
      ? { item: first.account, amount: first.amount, share: Math.round((first.amount / total.EGP) * 1000) / 10 }
      : null;
  return { total, count: live.length, avg, top, cancelled: rows.length - live.length };
}

export type IncomeSort = { key: "date" | "amount" | "ref"; dir: "asc" | "desc" };
export function sortIncome(rows: readonly IncomeRow[], s: IncomeSort) {
  const k = s.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const d =
      s.key === "amount"
        ? a.amount - b.amount
        : s.key === "ref"
          ? a.ref.localeCompare(b.ref, "en", { numeric: true })
          : a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, "en", { numeric: true });
    return d * k;
  });
}

/** what the row says under «البيان» */
export const incomeWhy = (r: IncomeRow) => r.notes || (r.asset ? `بيع الأصل ${r.asset}` : r.account);

export const INCOME_HEAD = ["#", "التاريخ", "رقم السند", "البند", "من مين", "البيان", "دخل على", "مركز التكلفة", "الحالة", "العملة", "المبلغ"] as const;
export function incomeReportRows(rows: readonly IncomeRow[]): (string | number)[][] {
  return rows.map((r, i) => [
    i + 1,
    r.date,
    r.ref,
    r.account,
    r.payer,
    incomeWhy(r),
    r.cash,
    r.cost_center ?? "",
    r.status === "reversed" ? "ملغي" : "معتمد",
    r.currency,
    r.amount,
  ]);
}
