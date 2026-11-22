// Pure helpers for the customer + supplier net (owner 2026-11-22).
import type { NetCurrency } from "./api";

export type NetSide = "him" | "us" | "even";
/** who owes whom after the net: «him» = he owes us, «us» = we owe him */
export const netSide = (c: Pick<NetCurrency, "net">): NetSide =>
  c.net > 0.005 ? "him" : c.net < -0.005 ? "us" : "even";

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
      key: "cust_credit",
      label: "رصيده عندنا كعميل",
      paper: "رصيدكم المتاح لدينا",
      amount: c.cust_credit,
      sign: -1,
    },
  ];
  return out.filter((l) => l.amount > 0.005);
}

/** the net settles exactly: the lines add up to `net` (checked in tests) */
export const linesTotal = (c: NetCurrency) =>
  Math.round(netLines(c).reduce((s, l) => s + l.sign * l.amount, 0) * 100) / 100;
