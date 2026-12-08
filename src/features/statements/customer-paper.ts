// The CUSTOMER's statement in the supplier statement's design (owner 2026-12-08: «نفس الشغل … لكل العملاء … بنفس
// التصميم»): the same plain object as `SupplierView`, with `side: "customer"` and the customer's own figures, so the
// same paper draws the PDF and the same portal page shows the link. Owner's answers (2026-12-08):
//   he owes us        → «رصيد مستحق عليكم لصالح شركة <company>»
//   he has a balance  → «رصيد دائن لكم لدى شركة <company>»
//   summary           → الصافي · المستحق عليكم · رصيدكم لدينا · إجمالي المسدد
//   register          → every booking of his in the period, coming ones too (selling price only)
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import { customerBookings, customerMoney, period } from "./customer-sheet";
import { paperModel } from "./paper";
import { payLine, type SupplierView, type ViewPayment, type ViewRegRow } from "./supplier-paper";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The customer page's figures, per currency. */
export type CustomerStanding = {
  /** plus = he owes us */
  net: number;
  /** what he owes on his bookings and his opening balance */
  owes: number;
  /** confirmed money of his not spent on a booking yet */
  credit: number;
  /** everything he paid in the period (the statement's own figure) */
  paid: number;
};

export type CustomerView = Omit<SupplierView, "standing" | "kind" | "place"> & {
  side: "customer";
  standing: CustomerStanding;
};
/** what the statement paper and the portal draw: a supplier's view (old snapshots have no `side`) or a customer's */
export type PartyView = SupplierView | CustomerView;
export const isCustomerView = (v: PartyView): v is CustomerView =>
  (v as CustomerView).side === "customer";

/**
 * The balance as the CUSTOMER reads it: no sign, the line under it says which way. `due` names who it is due to in
 * the same words the supplier's papers use — "supplier" = due to the reader (green), "company" = due to us (orange).
 */
export function customerSideBalance(
  net: number,
  company: string,
): { value: number; due: "supplier" | "company" | "none"; ar: string; en: string } {
  const value = Math.abs(net) < 0.005 ? 0 : net;
  if (value > 0)
    return {
      value,
      due: "company",
      ar: `رصيد مستحق عليكم لصالح شركة ${company}`,
      en: `Balance due to ${company}`,
    };
  if (value < 0)
    return {
      value,
      due: "supplier",
      ar: `رصيد دائن لكم لدى شركة ${company}`,
      en: `Your credit with ${company}`,
    };
  return { value: 0, due: "none", ar: "الرصيد مسدد", en: "Settled" };
}

/** The customer page's money in one currency: what he owes (opening included) and his unspent balance. */
export function customerStanding(
  owes: number | null | undefined,
  credit: number | null | undefined,
  paid: number,
): CustomerStanding {
  const o = Math.max(0, r2(Number(owes ?? 0)));
  const c = Math.max(0, r2(Number(credit ?? 0)));
  return { net: r2(o - c), owes: o, credit: c, paid: r2(paid) };
}

export function buildCustomerView(
  d: StatementDetail,
  rows: readonly StatementRow[],
  today: string,
  opts: { standing?: CustomerStanding | null } = {},
): CustomerView {
  const m = paperModel(d, rows, today);
  const per = period(d, today);
  const cur = d.currency;
  // every booking of his, coming ones too (owner 2026-12-08)
  const books = customerBookings(d);
  const register: ViewRegRow[] = [];
  let n = 0;
  for (const b of books)
    b.rows.forEach((r, i) => {
      n += 1;
      register.push({
        n,
        ref: b.ref,
        start: i === 0,
        name: r.name,
        title: r.title,
        service: r.service,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        roomType: r.roomType,
        meal: r.meal,
        rooms: r.rooms,
        countWord: r.countWord,
        nights: r.nights,
        total: r.total,
        paid: r.paid,
        remaining: r.remaining,
      });
    });
  const sum = (k: "total" | "paid" | "remaining") => r2(register.reduce((s, r) => s + r[k], 0));
  const payments: ViewPayment[] = customerMoney(d).map((x) => {
    const l = payLine(x);
    return {
      date: x.date,
      ref: x.ref,
      type: l.type,
      desc: l.desc,
      amount: x.amount,
      refund: x.refund,
    };
  });
  // where he stands: the customer page's figures; else the statement's own closing (plus = he owes us)
  const standing: CustomerStanding = opts.standing
    ? { ...opts.standing, paid: r2(m.paid) }
    : customerStanding(Math.max(0, m.closing), Math.max(0, -m.closing), m.paid);
  return {
    v: 1,
    side: "customer",
    key: `${d.generated_at}|${d.party.id}|${cur}|${d.from}|${d.to}|${register.length}|${payments.length}|c`,
    number: m.number,
    party: { name: d.party.name, code: d.party.code },
    currency: cur,
    period: per,
    issued: today,
    standing,
    bookings: books.length,
    register,
    totals: { total: sum("total"), paid: sum("paid"), remaining: sum("remaining") },
    payments,
    recon: {
      opening: m.opening,
      charged: m.charged,
      openingDue: m.openingDue,
      additions: m.additions,
      paid: m.paid,
      discounts: m.discounts,
      wht: m.wht,
      closing: m.closing,
    },
  };
}
