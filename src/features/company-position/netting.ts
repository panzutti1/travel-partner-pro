// «المقاصة» on the overview (owner 2026-12-15: «نفس الفكرة اللي عملناها في الشيتات … في النظرة العامة»; no
// before/after switch — «مش عايز زرار ده»). Same rule as the «التفاصيل» sheets (`netCustomers` / `netSuppliers`):
// a party that is on both sides of one card pair keeps only its difference. REPORT ONLY — the customer / supplier
// accounts, their pages and the ledger are not touched; the net of the page does not change (the same amount leaves
// both sides).
//  - customer: what he owes (opening + started bookings) against his money with us (free credit + prepaid). The
//    offset leaves the opening first, then the bookings; the free credit first, then the prepaid.
//  - supplier: our balance at him (free + advance; insurance stays apart, never netted) against what we owe him. The
//    offset leaves the free balance first, then the advance.
// The cards are the server's figures minus the offsets (so anything the rows don't cover stays as it is).
import type { CustomerRow, PositionNow, PositionParties, PositionPoint, SupplierRow } from "./api";
import { r2, sum } from "./model";

const take = (from: number, want: number) => r2(Math.min(Math.max(from, 0), Math.max(want, 0)));

export function netCustomer(c: CustomerRow): CustomerRow & { offset: number } {
  const opening = c.opening ?? r2(c.debt - (c.bk ?? 0));
  const bk = c.bk ?? 0;
  const free = c.free ?? r2(c.credit - c.prepaid);
  const offset = r2(Math.max(Math.min(c.debt, c.credit), 0));
  const fromOpening = take(opening, offset);
  const fromBk = take(bk, offset - fromOpening);
  const fromFree = take(free, offset);
  const fromPrepaid = take(c.prepaid, offset - fromFree);
  return {
    ...c,
    opening: r2(opening - fromOpening),
    bk: r2(bk - fromBk),
    free: r2(free - fromFree),
    prepaid: r2(c.prepaid - fromPrepaid),
    debt: r2(c.debt - offset),
    credit: r2(c.credit - offset),
    offset,
  };
}

export function netSupplier(s: SupplierRow): SupplierRow & { offset: number } {
  const advance = s.advance ?? 0;
  const free = r2(s.balance - advance);
  const offset = r2(Math.max(Math.min(s.balance, s.owed), 0));
  const fromFree = take(free, offset);
  const fromAdvance = take(advance, offset - fromFree);
  const balance = r2(s.balance - offset);
  return {
    ...s,
    ...(s.advance == null ? {} : { advance: r2(advance - fromAdvance) }),
    balance,
    owed: r2(s.owed - offset),
    held: r2(s.held - offset),
    offset,
  };
}

export type Netted = {
  now: PositionNow;
  parties: PositionParties;
  /** what left each side, per kind */
  offset: { customers: number; suppliers: number; total: number };
  /** the cards before the offset (the history chart stays on these) */
  gross: { assets: number; liabilities: number };
};

export function netPosition(now: PositionNow, p: PositionParties): Netted {
  const customers = p.customers.map(netCustomer);
  const suppliers = p.suppliers.map(netSupplier);
  const less = <T>(before: readonly T[], after: readonly T[], f: (x: T) => number) =>
    r2(before.reduce((s, x, i) => s + f(x) - f(after[i] as T), 0));

  const cOpening = less(p.customers, customers, (c) => c.opening ?? r2(c.debt - (c.bk ?? 0)));
  const cBk = less(p.customers, customers, (c) => c.bk ?? 0);
  const cFree = less(p.customers, customers, (c) => c.free ?? r2(c.credit - c.prepaid));
  const cPrepaid = less(p.customers, customers, (c) => c.prepaid);
  const sFree = less(p.suppliers, suppliers, (s) => s.balance - (s.advance ?? 0));
  const sAdvance = less(p.suppliers, suppliers, (s) => s.advance ?? 0);
  const sOwed = less(p.suppliers, suppliers, (s) => s.owed);
  const cust = r2(customers.reduce((s, c) => s + c.offset, 0));
  const sup = r2(suppliers.reduce((s, x) => s + x.offset, 0));

  const a = now.assets;
  const l = now.liabilities;
  const split = now.suppliers_split;
  return {
    now: {
      ...now,
      assets: {
        ...a,
        customers_opening: r2(a.customers_opening - cOpening),
        customers: r2(a.customers - cBk),
        suppliers_held: r2(a.suppliers_held - sFree - sAdvance),
      },
      liabilities: {
        ...l,
        customers_credit: r2(l.customers_credit - cFree),
        customers_prepaid: r2(l.customers_prepaid - cPrepaid),
        suppliers_owed: r2(l.suppliers_owed - sOwed),
      },
      ...(split
        ? {
            suppliers_split: {
              ...split,
              free: r2(split.free - sFree),
              advance: r2(split.advance - sAdvance),
            },
          }
        : {}),
    },
    parties: { ...p, customers, suppliers },
    offset: { customers: cust, suppliers: sup, total: r2(cust + sup) },
    gross: { assets: sum(a), liabilities: sum(l) },
  };
}

/** the history after netting: past days come netted from the server (`offset` set); today's point (offset null)
 *  takes the page's netted cards. Without the migration (no `offset` on past days) the series stays gross and
 *  `netted` is false — the chart says «قبل المقاصة» and the cards hide their assets / liabilities %. */
export function netSeries(series: readonly PositionPoint[], today: string, n: Netted | null) {
  const past = series.filter((p) => p.day < today);
  const netted =
    n !== null && (past.length === 0 || past.every((p) => typeof p.offset === "number"));
  if (!netted || !n) return { series: [...series], netted: false };
  const assets = sum(n.now.assets);
  const liabilities = sum(n.now.liabilities);
  return {
    series: series.map((p) =>
      p.day === today && p.offset == null
        ? { ...p, assets, liabilities, net: r2(assets - liabilities), offset: n.offset.total }
        : p,
    ),
    netted: true,
  };
}
