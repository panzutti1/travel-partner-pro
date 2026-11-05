// «أسعار الصرف»: pure helpers (rates are pounds for one unit of a currency).

export type FxCurrency = {
  code: string;
  name: string;
  symbol: string;
  rate: number | null;
  rate_date: string | null;
  source: "auto" | "manual" | null;
  updated_at: string | null;
  updated_by_name: string | null;
  previous: number | null;
};
export type FxHistory = { currency: string; date: string; rate: number; source: "auto" | "manual" };
export type FxOverview = {
  today: string;
  can_manage: boolean;
  fetch: { at: string | null; ok: boolean | null; message: string; provider_time: string };
  currencies: FxCurrency[];
  history: FxHistory[];
  last_reval: string | null;
};
export type RevalRow = {
  account_id: string;
  code: string;
  account_name: string;
  party_id: string | null;
  party_name: string | null;
  currency: string;
  balance: number;
  base: number;
  rate: number;
  target: number;
  diff: number;
};
export type RevalPreview = { date: string; open_from: string | null; rows: RevalRow[] };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Change against the previous rate, in percent (null when unknown). */
export function rateChange(rate: number | null, prev: number | null): number | null {
  if (!rate || !prev) return null;
  return Math.round(((rate - prev) / prev) * 10000) / 100;
}

/** Money typed in the account's currency → the booking's currency (rate = account units per booking unit). */
export const toBooking = (amount: number, rate: number) => (rate > 0 ? r2(amount / rate) : 0);
/** Money in the booking's currency → the account's currency. */
export const toAccount = (amount: number, rate: number) => r2(amount * rate);

/** One row per day, one column per currency (newest first). */
export function historyTable(history: readonly FxHistory[], codes: readonly string[]) {
  const by = new Map<string, Record<string, { rate: number; source: string }>>();
  for (const h of history) {
    const row = by.get(h.date) ?? {};
    row[h.currency] = { rate: h.rate, source: h.source };
    by.set(h.date, row);
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, row]) => ({ date, cells: codes.map((c) => row[c] ?? null) }));
}

/** Gains (+) and losses (−) of a revaluation from the books' point of view. */
export function revalTotals(rows: readonly RevalRow[]) {
  // a debit difference on an asset/customer is a gain; on a supplier/advance (credit side) it is a loss —
  // in both cases the books post −diff to «فروق العملة», so the net result is the sum of the differences.
  const net = r2(rows.reduce((s, r) => s + r.diff, 0));
  const gain = r2(rows.filter((r) => r.diff > 0).reduce((s, r) => s + r.diff, 0));
  const loss = r2(rows.filter((r) => r.diff < 0).reduce((s, r) => s - r.diff, 0));
  return { net, gain, loss };
}

/** Last day of the month before `today` (YYYY-MM-DD) — the usual revaluation date. */
export function lastMonthEnd(today: string): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1, 0));
  return d.toISOString().slice(0, 10);
}

/** «1 USD = 55.42 ج» */
export function rateText(code: string, rate: number | null): string {
  if (!rate) return "مفيش سعر";
  return `1 ${code} = ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(rate)} ج`;
}

/** The rate an exchange actually got (to per one from) and how far it is from the day's rate, in percent. */
export function exchangeRate(amount: number, toAmount: number, dayRate: number | null) {
  if (!(amount > 0) || !(toAmount > 0)) return { rate: null, gap: null };
  const rate = Math.round((toAmount / amount) * 1e6) / 1e6;
  const gap = dayRate ? Math.round(((rate - dayRate) / dayRate) * 10000) / 100 : null;
  return { rate, gap };
}

/** The server refuses an amount more than this % away from the day's rate (ops_private.fx_paid). */
export const FX_MAX_GAP = 15;
