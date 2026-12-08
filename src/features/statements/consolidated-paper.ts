// «كشف حساب موحّد» for a party that is a customer AND a supplier (owner 2026-12-08: «زي العملاء والموردين بالظبط …
// تيبل الحجوزات واحد فيه الحالة … مصطلح بروفيشنال … مدين ودائن»). Owner's answers: the column «طبيعة التعامل» reads
// «مبيعات» / «مشتريات»; one bookings table + one payments table; the supplier paper's look; his supplier side leaves
// out bookings not checked in yet (as his supplier statement). Built from the two statements' own views
// (`buildCustomerView`, `buildSupplierView`), so every figure is the one each statement already shows.
//
// Debit / credit are kept as the account is kept, and read by him:
//   مدين (عليكم)  = what raises what he owes us   — our sales to him, money we paid him, money we gave him back
//   دائن (لكم)    = what lowers it / what we owe him — our purchases from him, money he paid us, discounts on his bill
import type { CustomerView } from "./customer-paper";
import type { SupplierView, ViewPayment } from "./supplier-paper";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type DealKind = "sale" | "purchase";
export const DEAL_WORD: Record<DealKind, string> = { sale: "مبيعات", purchase: "مشتريات" };

export type ConsRegRow = {
  n: number;
  ref: string;
  /** the booking's first row */
  start: boolean;
  kind: DealKind;
  name: string;
  title: string;
  service: string;
  checkIn: string;
  checkOut: string;
  debit: number;
  credit: number;
  paid: number;
  remaining: number;
};

export type ConsPayment = {
  date: string;
  ref: string;
  /** «سداد منكم» · «مدفوع لكم» · «تسوية (مقاصة)» … */
  word: string;
  desc: string;
  debit: number;
  credit: number;
};

/** The page's figures (customer page + supplier page), per currency — the same as the «الكل» cards. */
export type ConsStanding = {
  /** he owes us: his customer dues + what the supplier owes us */
  ours: number;
  /** we owe him: his balance with us + what we owe the supplier */
  theirs: number;
  /** plus = he owes us */
  net: number;
  insurance: number;
};

export type ConsolidatedView = {
  key: string;
  party: { name: string; code: string };
  currency: string;
  period: { from: string; to: string };
  issued: string;
  /** each side as its own statement shows it */
  sides: {
    customer: { bookings: number; total: number; paid: number; remaining: number; closing: number };
    supplier: { bookings: number; total: number; paid: number; remaining: number; closing: number };
  };
  standing: ConsStanding;
  register: ConsRegRow[];
  regTotals: { debit: number; credit: number; paid: number; remaining: number };
  payments: ConsPayment[];
  payTotals: { debit: number; credit: number };
  /** plus = he owes us (customer closing − supplier closing) */
  closing: number;
};

/** a customer statement's payment line, as debit / credit */
function custPay(x: ViewPayment): ConsPayment {
  const a = Math.abs(x.amount);
  const base = { date: x.date, ref: x.ref, desc: x.desc };
  if (x.type === "تسوية") return { ...base, word: "تسوية (مقاصة)", debit: 0, credit: a };
  if (x.type === "خصم" || x.type === "خصم ضريبة")
    return { ...base, word: "خصم على حسابكم", debit: 0, credit: a };
  if (x.refund) return { ...base, word: "مبلغ مردود لكم", debit: a, credit: 0 };
  return { ...base, word: "سداد منكم", debit: 0, credit: a };
}

/** a supplier statement's payment line, as debit / credit (money to him raises his side of the account) */
function supPay(x: ViewPayment): ConsPayment {
  const a = Math.abs(x.amount);
  const base = { date: x.date, ref: x.ref, desc: x.desc };
  if (x.type === "تسوية") return { ...base, word: "تسوية (مقاصة)", debit: a, credit: 0 };
  if (x.type === "خصم ضريبة") return { ...base, word: "خصم تحت حساب الضريبة", debit: a, credit: 0 };
  if (x.type === "خصم") return { ...base, word: "خصم من مستحقاتكم", debit: a, credit: 0 };
  if (x.refund) return { ...base, word: "مبلغ مردود منكم", debit: 0, credit: a };
  return { ...base, word: "مدفوع لكم", debit: a, credit: 0 };
}

export function buildConsolidatedView(
  cust: CustomerView,
  sup: SupplierView,
  standing?: ConsStanding | null,
): ConsolidatedView {
  // one register: each booking's rows together, bookings by their first day
  type Group = { first: string; kind: DealKind; rows: Omit<ConsRegRow, "n" | "start">[] };
  const groups: Group[] = [];
  const add = (v: CustomerView | SupplierView, kind: DealKind) => {
    const by = new Map<string, Group>();
    for (const r of v.register) {
      let g = by.get(r.ref);
      if (!g) {
        g = { first: r.checkIn || "", kind, rows: [] };
        by.set(r.ref, g);
        groups.push(g);
      }
      if (r.checkIn && (!g.first || r.checkIn < g.first)) g.first = r.checkIn;
      g.rows.push({
        ref: r.ref,
        kind,
        name: r.name,
        title: r.title,
        service: r.service,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        debit: kind === "sale" ? r.total : 0,
        credit: kind === "purchase" ? r.total : 0,
        paid: r.paid,
        remaining: r.remaining,
      });
    }
  };
  add(cust, "sale");
  add(sup, "purchase");
  groups.sort(
    (a, b) =>
      a.first.localeCompare(b.first) ||
      (a.kind === b.kind ? 0 : a.kind === "sale" ? -1 : 1) ||
      (a.rows[0]?.ref ?? "").localeCompare(b.rows[0]?.ref ?? ""),
  );
  const register: ConsRegRow[] = [];
  for (const g of groups)
    g.rows.forEach((r, i) => register.push({ ...r, n: register.length + 1, start: i === 0 }));
  const rsum = (k: "debit" | "credit" | "paid" | "remaining") =>
    r2(register.reduce((s, r) => s + r[k], 0));

  const payments = [...cust.payments.map(custPay), ...sup.payments.map(supPay)].sort(
    (a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref),
  );
  const psum = (k: "debit" | "credit") => r2(payments.reduce((s, r) => s + r[k], 0));

  const closing = r2(cust.recon.closing - sup.recon.closing);
  const side = (v: CustomerView | SupplierView) => ({
    bookings: v.bookings,
    total: v.totals.total,
    paid: v.totals.paid,
    remaining: v.totals.remaining,
    closing: v.recon.closing,
  });
  return {
    key: `${cust.key}#${sup.key}`,
    party: cust.party,
    currency: cust.currency,
    period: {
      from: [cust.period.from, sup.period.from].filter(Boolean).sort()[0] ?? cust.period.from,
      to: [cust.period.to, sup.period.to].filter(Boolean).sort().reverse()[0] ?? cust.period.to,
    },
    issued: cust.issued,
    sides: { customer: side(cust), supplier: side(sup) },
    standing: standing ?? {
      ours: Math.max(0, cust.recon.closing),
      theirs: Math.max(0, sup.recon.closing),
      net: closing,
      insurance: 0,
    },
    register,
    regTotals: {
      debit: rsum("debit"),
      credit: rsum("credit"),
      paid: rsum("paid"),
      remaining: rsum("remaining"),
    },
    payments,
    payTotals: { debit: psum("debit"), credit: psum("credit") },
    closing,
  };
}
