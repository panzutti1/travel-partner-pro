// Pure helpers for the customer + supplier net (owner 2026-11-22).
import type { NetCurrency } from "./api";

export type NetSide = "him" | "us" | "even";
/** who owes whom after the net: «him» = he owes us, «us» = we owe him */
export const netSide = (c: Pick<NetCurrency, "net" | "net_expected">): NetSide => {
  const n = shownNet(c);
  return n > 0.005 ? "him" : n < -0.005 ? "us" : "even";
};
/** the net the statements show: with what the supplier will collect from the customer counted as paid at him */
export const shownNet = (c: Pick<NetCurrency, "net" | "net_expected">): number =>
  c.net_expected ?? c.net;

/** a currency with nothing open (a settled account still gets its combined statement, «الحساب مسدد بالكامل») */
export const zeroNet = (currency: string): NetCurrency => ({
  currency,
  cust_owes: 0,
  cust_pending: 0,
  cust_credit: 0,
  sup_owed: 0,
  our_balance: 0,
  our_insurance: 0,
  net: 0,
  nettable: 0,
});

/** the net lines, in the order the page and the paper show them (sign: + raises what he owes us) */
export function netLines(
  c: NetCurrency,
): { key: string; label: string; paper: string; amount: number; sign: 1 | -1 }[] {
  const out: { key: string; label: string; paper: string; amount: number; sign: 1 | -1 }[] = [
    {
      key: "cust_owes",
      label: "عليه لينا كعميل",
      paper: "المستحق عليكم عن حجوزاتكم معنا",
      amount: c.cust_owes,
      sign: 1,
    },
    {
      key: "our_balance",
      label: "رصيدنا عنده كمورد",
      paper: "رصيدنا المتاح لديكم",
      amount: c.our_balance,
      sign: 1,
    },
    {
      key: "sup_owed",
      label: "علينا له كمورد",
      paper: "المستحق لكم عن خدماتكم المقدمة لنا",
      amount: c.sup_owed,
      sign: -1,
    },
    {
      key: "sup_planned",
      label: "هيحصّله المورد من العميل عند التنفيذ",
      paper: "يسدَّد لدى المورد مباشرة من العميل عند تنفيذ الخدمة",
      amount: (c.sup_planned ?? 0) + (c.sup_planned_extra ?? 0),
      sign: 1,
    },
    {
      key: "cust_credit",
      label: "رصيده عندنا كعميل",
      paper: "رصيدكم المتاح لدينا",
      amount: c.cust_credit,
      sign: -1,
    },
  ];
  return out.filter((l) => l.amount > 0.005);
}

/** the net settles exactly: the lines add up to the shown net (checked in tests) */
export const linesTotal = (c: NetCurrency) =>
  Math.round(netLines(c).reduce((s, l) => s + l.sign * l.amount, 0) * 100) / 100;

/**
 * Before paying a supplier who is also a customer still owing us (owner 2026-11-22: «فكّرني أعمل مقاصة بدل ما
 * أحوّله فلوس»): how much of the payment netting can settle. Null when there is nothing to net.
 */
export function nettingAdvice(
  c: Pick<NetCurrency, "nettable">,
  amount?: number,
): { net: number; rest: number; covers: boolean } | null {
  const can = Math.round(Number(c.nettable) * 100) / 100;
  if (!(can > 0.005)) return null;
  if (amount === undefined || !(amount > 0)) return { net: can, rest: 0, covers: false };
  const net = Math.min(can, amount);
  const rest = Math.round((amount - net) * 100) / 100;
  return { net, rest, covers: rest <= 0.005 };
}

/** his price against the others: % above (+) or below (−) their average, rounded; null with no one to compare */
export function priceGap(his: number, others: number | null): number | null {
  if (others === null || !(others > 0)) return null;
  return Math.round(((his - others) / others) * 1000) / 10;
}
