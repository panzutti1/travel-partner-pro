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
