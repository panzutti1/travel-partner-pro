// «الكل» — one page for a party that is customer AND supplier (owner 2026-11-22: «عايز جنبها أشوفه ككل صفحة
// واحدة … فيها كل البيانات وكعميل وكمورد بعنا له قد إيه»). Pure helpers over the two profiles already loaded
// (customer_profile + supplier_profile); nothing new on the server.
import type { CustomerProfile } from "@/features/customers/model";
import type { SupplierProfile } from "@/features/suppliers/model";

export type Money = Record<string, number>;
const add = (m: Money, cur: string, v: number | null | undefined) => {
  const n = Number(v ?? 0);
  if (!n) return;
  m[cur] = Math.round(((m[cur] ?? 0) + n) * 100) / 100;
};

/** what happened with him on each side and together, per currency */
export function partyTotals(c: CustomerProfile, s: SupplierProfile) {
  const sold: Money = {}; // what we sold him (his bookings with us)
  const paidUs: Money = {}; // what he paid us on them
  const owesUs: Money = {}; // still owed by him on them
  const custProfit: Money = {}; // our profit on his bookings
  const bought: Money = {}; // what we bought from him (cost of his services)
  const resold: Money = {}; // what we sold his services for
  const paidHim: Money = {}; // what we paid him
  const supProfit: Money = {}; // our profit on his services
  for (const m of c.stats.money) {
    add(sold, m.currency, m.sold);
    add(paidUs, m.currency, m.paid);
    add(owesUs, m.currency, m.owes);
    add(custProfit, m.currency, m.profit);
  }
  for (const m of s.stats.money) {
    add(bought, m.currency, m.cost);
    add(resold, m.currency, m.sell);
    add(supProfit, m.currency, m.profit);
  }
  for (const b of s.balances?.supplier ?? []) add(paidHim, b.currency, b.paid);
  const volume: Money = {};
  const profit: Money = {};
  for (const [k, v] of Object.entries(sold)) add(volume, k, v);
  for (const [k, v] of Object.entries(bought)) add(volume, k, v);
  for (const [k, v] of Object.entries(custProfit)) add(profit, k, v);
  for (const [k, v] of Object.entries(supProfit)) add(profit, k, v);
  return {
    sold,
    paidUs,
    owesUs,
    custProfit,
    bought,
    resold,
    paidHim,
    supProfit,
    volume,
    profit,
  };
}

export type AllBooking = {
  side: "customer" | "supplier";
  reservation_id: string;
  ref: string;
  kind: string;
  title: string | null;
  /** who the booking is for: the receiver on his own bookings, our customer on his services */
  who: string | null;
  start: string | null;
  end: string | null;
  stage: string;
  cancelled: boolean;
  currency: string;
  /** customer side: his price; supplier side: our cost with him */
  amount: number;
  paid: number;
  left: number;
};

/** every booking with him, both sides, newest arrival first (no date last) */
export function allBookings(c: CustomerProfile, s: SupplierProfile): AllBooking[] {
  const rows: AllBooking[] = [
    ...c.bookings.map((b): AllBooking => ({
      side: "customer",
      reservation_id: b.reservation_id,
      ref: b.ref,
      kind: b.kind,
      title: b.title,
      who: b.guest,
      start: b.start,
      end: b.end,
      stage: b.stage,
      cancelled: b.cancelled,
      currency: b.currency,
      amount: Number(b.due),
      paid: Number(b.paid),
      left: Number(b.owes),
    })),
    ...s.bookings.map((b): AllBooking => {
      const amount = Number(b.cost ?? 0);
      const paid = Number(b.paid ?? 0);
      return {
        side: "supplier",
        reservation_id: b.reservation_id,
        ref: b.ref,
        kind: b.kind,
        title: b.title,
        who: b.customer,
        start: b.start,
        end: b.end,
        stage: b.stage,
        cancelled: b.cancelled,
        currency: b.currency,
        amount,
        paid,
        left: b.cancelled ? 0 : Math.max(0, Math.round((amount - paid) * 100) / 100),
      };
    }),
  ];
  return rows.sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""));
}

export type AllFilter = "all" | "customer" | "supplier" | "live" | "open";
export const ALL_FILTERS: [AllFilter, string][] = [
  ["all", "الكل"],
  ["customer", "حجوزاته كعميل"],
  ["supplier", "خدماته لينا كمورد"],
  ["live", "شغالة"],
  ["open", "فيها فلوس مفتوحة"],
];
const LIVE = new Set(["awaiting", "hotel_confirmation", "confirmed"]);
export function filterAll(rows: readonly AllBooking[], f: AllFilter): AllBooking[] {
  if (f === "customer" || f === "supplier") return rows.filter((r) => r.side === f);
  if (f === "live") return rows.filter((r) => !r.cancelled && LIVE.has(r.stage));
  if (f === "open") return rows.filter((r) => r.left > 0.005);
  return [...rows];
}

/** bookings per year on each side, newest year first */
export function byYear(c: CustomerProfile, s: SupplierProfile) {
  const m = new Map<number, { year: number; customer: number; supplier: number }>();
  for (const y of c.stats.by_year)
    m.set(y.year, { year: y.year, customer: y.bookings, supplier: m.get(y.year)?.supplier ?? 0 });
  for (const y of s.stats.by_year)
    m.set(y.year, { year: y.year, customer: m.get(y.year)?.customer ?? 0, supplier: y.bookings });
  return [...m.values()].sort((a, b) => b.year - a.year);
}

/** the earliest of two dates (either may be missing) */
export const earliest = (a: string | null, b: string | null) =>
  a && b ? (a < b ? a : b) : (a ?? b);
export const latest = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

export type MonthRow = { month: string; sold: number; bought: number };

/**
 * «البيع والشراء بالشهور» (owner 2026-11-22): the last `n` months up to this one, by the service's month, in one
 * currency (the one with the most business when not given). Cancelled bookings are left out.
 */
export function monthly(
  rows: readonly AllBooking[],
  today: string,
  n = 12,
  currency?: string,
): { currency: string; months: MonthRow[] } {
  const vol = new Map<string, number>();
  for (const r of rows)
    if (!r.cancelled) vol.set(r.currency, (vol.get(r.currency) ?? 0) + r.amount);
  const cur = currency ?? [...vol.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "EGP";
  const [y, m] = today.slice(0, 7).split("-").map(Number) as [number, number];
  const months: MonthRow[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), sold: 0, bought: 0 });
  }
  const at = new Map(months.map((x) => [x.month, x]));
  for (const r of rows) {
    if (r.cancelled || r.currency !== cur || !r.start) continue;
    const row = at.get(r.start.slice(0, 7));
    if (!row) continue;
    if (r.side === "customer") row.sold = Math.round((row.sold + r.amount) * 100) / 100;
    else row.bought = Math.round((row.bought + r.amount) * 100) / 100;
  }
  return { currency: cur, months };
}

/** last 3 months against the 3 before them: «up» / «down» / «flat» (±10%), or null with no history */
export function trend(months: readonly MonthRow[]): "up" | "down" | "flat" | null {
  const sum = (xs: readonly MonthRow[]) => xs.reduce((s, x) => s + x.sold + x.bought, 0);
  const last = sum(months.slice(-3));
  const before = sum(months.slice(-6, -3));
  if (!before && !last) return null;
  if (!before) return "up";
  const ch = (last - before) / before;
  return ch > 0.1 ? "up" : ch < -0.1 ? "down" : "flat";
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const clean = (m: Money): Money =>
  Object.fromEntries(
    Object.entries(m)
      .filter(([, v]) => Math.abs(v) >= 0.005)
      .map(([k, v]) => [k, r2(v)]),
  );
const sumOf = (...ms: Money[]): Money => {
  const out: Money = {};
  for (const m of ms) for (const [k, v] of Object.entries(m)) out[k] = (out[k] ?? 0) + v;
  return clean(out);
};

/**
 * «الحساب الموحّد» = his customer account + his supplier account, with the SAME figures each page shows (owner
 * 2026-12-08: «ليه ما بضربش حساب العميل وحساب المورد ويطلع لي الحساب الموحد؟»). Customer page: «المستحقات على
 * العميل» (`stats.money[].owes`) and «المستحقات للعميل» (`balances`). Supplier page (`supplierStanding().after`):
 * «المستحقات على المورد» (`ahead`) and «المستحقات للمورد» (`now`, checked-in bookings only). Per currency:
 * لينا = his customer dues + what the supplier owes us; علينا = his balance with us + what we owe the supplier;
 * الصافي = لينا − علينا (+ he owes us); يتقاص = the smaller of the two.
 */
export function unifiedAccount(
  c: Pick<CustomerProfile, "stats" | "balances">,
  sup: { ahead: Money; now: Money },
) {
  const custOwes: Money = {};
  for (const m of c.stats.money) if (Number(m.owes) > 0) custOwes[m.currency] = Number(m.owes);
  const custBalance: Money = {};
  for (const b of c.balances)
    if (Number(b.balance) > 0) custBalance[b.currency] = Number(b.balance);
  const ours = sumOf(custOwes, sup.ahead);
  const theirs = sumOf(custBalance, sup.now);
  const net: Money = {};
  const room: Money = {};
  for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    net[k] = (ours[k] ?? 0) - (theirs[k] ?? 0);
    room[k] = Math.min(ours[k] ?? 0, theirs[k] ?? 0);
  }
  return {
    custOwes: clean(custOwes),
    custBalance: clean(custBalance),
    supAhead: clean(sup.ahead),
    supNow: clean(sup.now),
    ours,
    theirs,
    net: clean(net),
    room: clean(room),
  };
}
