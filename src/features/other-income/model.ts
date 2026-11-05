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
