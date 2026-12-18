// Pure helpers of «الخزن والحسابات» (owner 2026-12-05): filters and the four cards.
import type { CashAccount } from "@/features/master-data/api";
import { CASH_ACCOUNT_KINDS } from "@/features/master-data/model";
import { isPartnerLoan } from "@/features/partner-loan/model";

export const KIND_WORD: Record<string, string> = { ...CASH_ACCOUNT_KINDS };

export type AccountFilters = {
  q: string;
  currency: string;
  kind: string;
  /** active (default — cancelled accounts are hidden, owner 2026-11-30), closed, or "" = all */
  status: "active" | "closed" | "";
  /** custodian name, "-" = none, "" = any */
  keeper: string;
  /** show the internal NET-… accounts (netting / withholding) */
  internal: boolean;
};

export const EMPTY_FILTERS: AccountFilters = {
  q: "",
  currency: "",
  kind: "",
  status: "active",
  keeper: "",
  internal: false,
};

type Row = Pick<
  CashAccount,
  | "code"
  | "name"
  | "kind"
  | "currency"
  | "bank_name"
  | "account_number"
  | "is_active"
  | "custodian_id"
>;

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْ]/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export const isInternal = (a: Pick<CashAccount, "code">) => a.code.startsWith("NET-");

export function filterAccounts<T extends Row>(
  rows: T[],
  f: AccountFilters,
  keeperOf: (a: T) => string,
): T[] {
  const q = fold(f.q.trim());
  return rows.filter((a) => {
    if (!f.internal && isInternal(a)) return false;
    if (f.status === "active" && !a.is_active) return false;
    if (f.status === "closed" && a.is_active) return false;
    if (f.currency && a.currency !== f.currency) return false;
    if (f.kind && a.kind !== f.kind) return false;
    if (f.keeper === "-" && a.custodian_id) return false;
    if (f.keeper && f.keeper !== "-" && keeperOf(a) !== f.keeper) return false;
    if (q) {
      const hay = fold(
        [a.code, a.name, a.bank_name ?? "", a.account_number ?? "", keeperOf(a)].join(" "),
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** The four cards: real accounts only (NET-… left out, like every cash dashboard); balances per currency. */
export function accountCards<T extends Row & { id: string }>(
  rows: T[],
  balances: Map<string, number>,
) {
  // NET-… and the partner-loan account («PL-…», the partner's own money) are not company cash
  const real = rows.filter((a) => !isInternal(a) && !isPartnerLoan(a));
  const live = real.filter((a) => a.is_active);
  const banks = live.filter((a) => a.kind === "bank");
  const total: Record<string, number> = {};
  for (const a of live) {
    const b = balances.get(a.id);
    if (b === undefined) continue;
    total[a.currency] = Math.round(((total[a.currency] ?? 0) + b) * 100) / 100;
  }
  return {
    cashboxes: live.filter((a) => a.kind === "cashbox").length,
    banks: banks.length,
    bankNames: new Set(banks.map((a) => fold((a.bank_name || a.name).trim()))).size,
    wallets: live.filter((a) => a.kind === "wallet").length,
    active: live.length,
    closed: real.length - live.length,
    total,
  };
}
