/**
 * «حساب تمويل الشريك» (owner 2026-12-19): the partner's own money he pays company costs from. Its balance is ≤ 0
 * (minus = what the company owes him). The server makes its code start with «PL-» (`partner_loan_account_create`),
 * so screens can tell it from the company's money the same way they tell the internal NET-… accounts.
 * Only the general managers pay from it or pay him back (`fin_private.move`); nothing else comes into it.
 */
export const PARTNER_LOAN_PREFIX = "PL-";

export const isPartnerLoan = (a: { code?: string | null } | null | undefined): boolean =>
  Boolean(a?.code?.startsWith(PARTNER_LOAN_PREFIX));

/** money that is not the company's: internal NET-… accounts and partner-loan accounts */
export const isNotCompanyMoney = (a: { code?: string | null }): boolean =>
  Boolean(a.code?.startsWith("NET-")) || isPartnerLoan(a);

/** what the company owes on a partner-loan account (its balance is minus) */
export const partnerOwed = (balance: number): number => Math.max(0, -Number(balance || 0));

export type PartnerLoan = {
  id: string;
  code: string;
  name: string;
  currency: string;
  is_active: boolean;
  owed: number;
  lent: number;
  repaid: number;
  movements: number;
  last_move: string | null;
};

export function readPartnerLoans(raw: unknown): PartnerLoan[] {
  if (!Array.isArray(raw)) return [];
  type Raw = Partial<Record<keyof PartnerLoan, unknown>>;
  return raw.map((r: Raw) => ({
    id: String(r.id),
    code: String(r.code ?? ""),
    name: String(r.name ?? ""),
    currency: String(r.currency ?? "EGP"),
    is_active: r.is_active !== false,
    owed: Number(r.owed ?? 0),
    lent: Number(r.lent ?? 0),
    repaid: Number(r.repaid ?? 0),
    movements: Number(r.movements ?? 0),
    last_move: r.last_move ? String(r.last_move) : null,
  }));
}

/** a repayment amount: > 0 and not above the debt */
export function repayProblem(amount: number, owed: number): string {
  if (!(amount > 0)) return "اكتب المبلغ";
  if (amount > owed + 0.001) return "المبلغ أكبر من الدين اللي للشريك";
  return "";
}
