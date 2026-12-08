// Pure rules of the supplier statement (owner 2026-12-08), kept apart so they can be tested — and the statement as
// one plain object (`SupplierView`): the PDF draws it, and the supplier portal link stores it as its fixed snapshot
// (owner 2026-12-08: «نفس المحتوى والأرقام اللي في الـ PDF»), so both always show the same figures.
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import { customerBookings, customerMoney, period, type CustMoneyRow } from "./customer-sheet";
import { paperModel } from "./paper";

/** What the customer paid AT THE SUPPLIER on a booking (by ref): everything collected there, and its part above
 *  the cost. */
export type CollectedAtSupplier = Record<string, { amount: number; extra: number }>;

const fmt2 = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** the small text under a booking paid at the supplier (empty when nothing was collected there) */
export function collectedLine(
  c: { amount: number; extra: number } | undefined,
  cur: string,
): string {
  if (!c || !(c.amount > 0.005)) return "";
  return c.extra > 0.005
    ? `تم السداد لدى المورد ${cur} ${fmt2(c.amount)} — منها ${cur} ${fmt2(c.extra)} زيادة عن التكلفة لصالحنا`
    : `تم السداد لدى المورد ${cur} ${fmt2(c.amount)}`;
}

/** the register's bookings: everything but what has not started yet (owner 2026-12-08) */
export function registerBookings<T extends { checked_in?: boolean; status: string }>(
  list: readonly T[],
): T[] {
  return list.filter((b) => !(b.checked_in === false && b.status !== "cancelled"));
}

/** The supplier page's four cards (see `supplierStanding`), per currency. */
export type SupplierStanding = {
  insurance: number;
  /** signed: minus = we owe him */
  net: number;
  owesUs: number;
  weOwe: number;
  /** bookings not checked in yet (not counted until check-in) */
  coming: number;
  comingRefs: string[];
};

/** a payment line as the payments table shows it: its type in a word + a description (no internal notes — owner
 *  2026-12-08: nothing written on the paper) */
export function payLine(x: CustMoneyRow): { type: string; desc: string } {
  const type =
    x.move === "خصم" || x.move === "خصم ضريبة"
      ? x.move
      : x.move === "مقاصة"
        ? "تسوية"
        : x.refund
          ? "استرداد"
          : "دفعة";
  const how = [x.way, x.account].filter(Boolean).join(" — ");
  const desc = [x.ref, how, x.transferRef ? `تحويل رقم ${x.transferRef}` : ""]
    .filter(Boolean)
    .join(" · ");
  return { type, desc };
}

export type ViewRegRow = {
  n: number;
  ref: string;
  start: boolean;
  name: string;
  title: string;
  service: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  meal: string;
  rooms: number | null;
  countWord: string;
  nights: number | null;
  total: number;
  paid: number;
  remaining: number;
  /** the small line under a booking's last row: what the customer paid at the supplier */
  under?: string;
};
export type ViewPayment = {
  date: string;
  ref: string;
  type: string;
  desc: string;
  amount: number;
  refund: boolean;
};
export type ViewRecon = {
  opening: number;
  charged: number;
  openingDue: number;
  additions: number;
  paid: number;
  discounts: number;
  wht: number;
  /** ≥ 0 = we owe him */
  closing: number;
};

/** The supplier statement as one plain object: what the PDF draws and the portal snapshot keeps. */
export type SupplierView = {
  v: 1;
  /** changes whenever the content changes (used to lay the pages out again) */
  key: string;
  number: string;
  party: { name: string; code: string };
  kind?: string;
  place?: string;
  currency: string;
  period: { from: string; to: string };
  issued: string;
  standing: SupplierStanding;
  bookings: number;
  register: ViewRegRow[];
  totals: { total: number; paid: number; remaining: number };
  payments: ViewPayment[];
  recon: ViewRecon;
};

/** one move of a supplier's excess: collected on booking `from`, set against booking `to` */
export type ExcessMove = {
  from: string;
  to: string;
  amount: number;
  /** the supplier payment it was booked as */ doc?: string;
};

/**
 * The payments table the same way (owner 2026-12-08: «السداد المباشر عند الفندق … مش باين المبلغ بالكامل»): the
 * supplier payments that booked the excess (e.g. PY26-00025 2,400 + PY26-00026 600) are folded into the direct
 * payment of the booking it was collected on (DP26-00011 18,000 → 21,000). Same total; display only.
 */
export function foldExcessPayments(
  payments: ViewPayment[],
  moves: readonly { ref: string; kind: string; bookings: { ref: string }[] }[],
  excess: readonly ExcessMove[],
): ViewPayment[] {
  const srcOf = new Map<string, string>();
  for (const x of excess) if (x.doc && !srcOf.has(x.doc)) srcOf.set(x.doc, x.from);
  if (!srcOf.size) return payments;
  const directOf = new Map<string, string>(); // booking → its direct payment's ref
  for (const m of moves)
    if (m.kind === "direct_payment")
      for (const b of m.bookings ?? []) if (!directOf.has(b.ref)) directOf.set(b.ref, m.ref);
  const out = payments.map((p) => ({ ...p }));
  const byRef = new Map(out.map((p) => [p.ref, p]));
  const drop = new Set<string>();
  for (const p of out) {
    const src = srcOf.get(p.ref);
    const target = src ? byRef.get(directOf.get(src) ?? "") : undefined;
    if (!target || target === p || p.refund || target.refund) continue;
    target.amount = r2(target.amount + p.amount);
    drop.add(p.ref);
  }
  return out.filter((p) => !drop.has(p.ref));
}

/**
 * On the supplier's papers the money the customer paid AT the supplier stays on the booking it was paid for
 * (owner 2026-12-08, R26-00029: «المدفوع يبقى 21,000 والمتبقي بالسالب»): the part above the cost that the system
 * set against his other bookings is shown on its own booking (paid up, remaining below zero) and taken off the
 * bookings it went to, so no amount is counted twice. Display only — the books keep their allocations.
 * Changes the register rows in place (a booking's last row carries it).
 */
export function moveExcess(register: ViewRegRow[], excess: readonly ExcessMove[]): void {
  const rows = new Map<string, ViewRegRow[]>();
  for (const r of register) rows.set(r.ref, [...(rows.get(r.ref) ?? []), r]);
  const fix = (r: ViewRegRow) => {
    r.paid = r2(r.paid);
    r.remaining = r2(r.total - r.paid);
  };
  for (const x of excess) {
    const a = r2(Number(x.amount));
    if (!(a > 0.005) || x.from === x.to) continue;
    const from = rows.get(x.from);
    const to = rows.get(x.to);
    // the booking it was paid for: on its last row
    if (from?.length) {
      const r = from[from.length - 1]!;
      r.paid += a;
      fix(r);
    }
    // the bookings it went to: off their rows, last first, never below zero on a row
    if (to?.length) {
      let left = a;
      for (let i = to.length - 1; i >= 0 && left > 0.005; i--) {
        const r = to[i]!;
        const take = Math.min(left, Math.max(0, r.paid));
        r.paid -= take;
        left = r2(left - take);
        fix(r);
      }
    }
  }
}

export function buildSupplierView(
  d: StatementDetail,
  rows: readonly StatementRow[],
  today: string,
  opts: {
    standing?: SupplierStanding | null;
    collected?: CollectedAtSupplier;
    /** what the supplier collected above a booking's cost and the system set against other bookings of his
     *  (`supplier_offset_history`, kind hotel_excess), in this statement's currency */
    excess?: readonly ExcessMove[];
    kind?: string;
    place?: string;
  } = {},
): SupplierView {
  const m = paperModel(d, rows, today);
  const per = period(d, today);
  const cur = d.currency;
  // bookings not checked in yet stay out of the register and its totals (owner 2026-12-08)
  const books = customerBookings({ ...d, bookings: registerBookings(d.bookings) });
  const register: ViewRegRow[] = [];
  let n = 0;
  for (const b of books)
    b.rows.forEach((r, i) => {
      n += 1;
      const under = i === b.rows.length - 1 ? collectedLine(opts.collected?.[b.ref], cur) : "";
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
        ...(under ? { under } : {}),
      });
    });
  moveExcess(register, opts.excess ?? []);
  const sum = (k: "total" | "paid" | "remaining") => r2(register.reduce((s, r) => s + r[k], 0));
  const payments0: ViewPayment[] = customerMoney(d).map((x) => {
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
  const payments = foldExcessPayments(payments0, d.moves, opts.excess ?? []);
  // where we stand: the supplier page's cards; else the statement's own closing balance
  const standing: SupplierStanding = opts.standing ?? {
    insurance: m.insurance,
    net: -m.closing,
    owesUs: m.closing < 0 ? -m.closing : 0,
    weOwe: m.closing > 0 ? m.closing : 0,
    coming: m.coming,
    comingRefs: m.comingRefs,
  };
  return {
    v: 1,
    key: `${d.generated_at}|${d.party.id}|${cur}|${d.from}|${d.to}|${register.length}|${payments.length}`,
    number: m.number,
    party: { name: d.party.name, code: d.party.code },
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.place ? { place: opts.place } : {}),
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

/**
 * The balance as the SUPPLIER reads it (owner 2026-12-08: «المورد هو اللي بيشوفه مش إحنا»): our net is minus when we
 * owe him, so on his papers (the PDF and the portal link) the sign is turned — plus = «رصيد مستحق لكم», minus =
 * «رصيد مستحق لصالح شركة <company>». `ourNet` follows `SupplierStanding.net` (minus = we owe him).
 */
export function supplierSideBalance(
  ourNet: number,
  company: string,
): { value: number; due: "supplier" | "company" | "none"; ar: string; en: string } {
  const value = Math.abs(ourNet) < 0.005 ? 0 : -ourNet;
  if (value > 0) return { value, due: "supplier", ar: "رصيد مستحق لكم", en: "Balance due to you" };
  if (value < 0)
    return {
      value,
      due: "company",
      ar: `رصيد مستحق لصالح شركة ${company}`,
      en: `Balance due to ${company}`,
    };
  return { value: 0, due: "none", ar: "الرصيد مسدد", en: "Settled" };
}

/**
 * A balance on the supplier's papers: NO sign (owner 2026-12-08: «السالب دي تتفهم غلط … يتكتب الرصيد المستحق على
 * طول وتحت الحالة بتاعته») — the direction is the line under it (`supplierSideBalance(…).ar / .en`) and its colour.
 */
export function balanceMoney(v: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v));
}

/** a signed amount: «750.00» / «−750.00» (no longer used for the balance on the supplier's papers) */
export function signedMoney(v: number): string {
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v));
  return v < -0.005 ? `−${s}` : s;
}

/** the «paid at the supplier» line as the supplier reads it: «لصالحنا» → «لصالح شركة <company>» (also old snapshots) */
export function underForSupplier(text: string, company: string): string {
  return text.replace(/لصالحنا/g, `لصالح شركة ${company}`);
}
export function viewForSupplier<V extends SupplierView>(v: V, company: string): V {
  if (!v.register.some((r) => r.under)) return v;
  return {
    ...v,
    register: v.register.map((r) =>
      r.under ? { ...r, under: underForSupplier(r.under, company) } : r,
    ),
  };
}
