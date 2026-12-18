// «أرصدة الخزائن والحسابات» (owner 2026-12-05, reference screenshot + prompt): pure helpers for the board — the four
// cards, the account filters, CSV rows. Balances come only from `fin_cash_account_summary` (unchanged: confirmed
// movements, a transfer finance hasn't confirmed is not counted); in / out per period from `fin_cash_period` (same rule).
import type { AccountSummary, CashPeriod } from "@/features/finance/api";
import { isPartnerLoan } from "@/features/partner-loan/model";

export const KIND_WORD: Record<string, string> = {
  cashbox: "خزينة نقدية",
  bank: "حساب بنكي",
  wallet: "محفظة إلكترونية",
  card_terminal: "ماكينة فيزا",
};

/** internal accounts (netting, withholding) — never real cash, left out of the cards like every cash dashboard */
export const isInternal = (a: Pick<AccountSummary, "code">) => a.code.startsWith("NET-");

const r2 = (n: number) => Math.round(n * 100) / 100;

export type Totals = {
  balance: Record<string, number>;
  inflow: Record<string, number>;
  outflow: Record<string, number>;
  movements: number;
  prevInflow: Record<string, number>;
  prevOutflow: Record<string, number>;
  prevMovements: number;
};

/** the four cards: real accounts only (no NET-…), per currency — over the accounts the filters show (owner
 *  2026-12-08: «تتغير مع الفلتر»); `internal` counts the NET-… accounts too (when only they are shown) */
export function cardTotals(
  accounts: readonly AccountSummary[],
  period: ReadonlyMap<string, CashPeriod> | undefined,
  { internal = false }: { internal?: boolean } = {},
): Totals {
  const t: Totals = {
    balance: {},
    inflow: {},
    outflow: {},
    movements: 0,
    prevInflow: {},
    prevOutflow: {},
    prevMovements: 0,
  };
  const add = (m: Record<string, number>, c: string, v: number) => (m[c] = r2((m[c] ?? 0) + v));
  for (const a of accounts) {
    if (isInternal(a) && !internal) continue;
    // the partner's own money is never the company's cash (owner 2026-12-19)
    if (isPartnerLoan(a)) continue;
    add(t.balance, a.currency, Number(a.balance));
    const p = period?.get(a.id);
    if (!p) continue;
    add(t.inflow, a.currency, p.inflow);
    add(t.outflow, a.currency, p.outflow);
    add(t.prevInflow, a.currency, p.prev_inflow);
    add(t.prevOutflow, a.currency, p.prev_outflow);
    t.movements += p.movements;
    t.prevMovements += p.prev_movements;
  }
  return t;
}

/** % change vs the period before; null when there is nothing before to compare with */
export function change(now: number, before: number): number | null {
  if (!(before > 0)) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

export type AccountFilters = {
  q: string;
  kind: string;
  status: "active" | "inactive" | "";
  currency: string;
  /** «اللي فيها حركة في الفترة بس» */
  moved: boolean;
  /** show the internal NET-… accounts */
  internal: boolean;
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();

export function filterAccounts(
  list: readonly AccountSummary[],
  f: AccountFilters,
  period: ReadonlyMap<string, CashPeriod> | undefined,
): AccountSummary[] {
  const q = fold(f.q);
  return list.filter((a) => {
    if (!f.internal && isInternal(a)) return false;
    if (f.kind && a.kind !== f.kind) return false;
    if (f.status === "active" && !a.is_active) return false;
    if (f.status === "inactive" && a.is_active) return false;
    if (f.currency && a.currency !== f.currency) return false;
    if (f.moved && !((period?.get(a.id)?.movements ?? 0) > 0)) return false;
    return !q || fold(a.name).includes(q) || fold(a.code).includes(q);
  });
}

export const money = (v: number, cur: string) =>
  `${cur} ${new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;

export const sumText = (by: Record<string, number>, fallback = "EGP") => {
  const e = Object.entries(by);
  return e.length ? e.map(([c, v]) => money(v, c)).join(" + ") : money(0, fallback);
};

/** the main currency of a per-currency total (EGP first) */
export const mainOf = (by: Record<string, number>) => by["EGP"] ?? Object.values(by)[0] ?? 0;

/** first day of this month (Cairo date string) */
export const monthStart = (today: string) => `${today.slice(0, 8)}01`;
