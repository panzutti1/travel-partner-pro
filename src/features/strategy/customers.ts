// «تحليل العملاء» — pure helpers over public.strategy_customers / strategy_customer_detail (owner 2026-11-29):
// ranking, concentration and risk, who grows / shrinks vs the period just before, segments and services.
import type { Segment } from "./api";
import { fold } from "@/features/new-booking/hotel-search";

export type CustomerRow = {
  id: string;
  name: string;
  segment: Segment;
  mode: "cash" | "credit";
  credit_limit: number | null;
  sales: number;
  sales_prev: number;
  bookings: number;
  bookings_prev: number;
  revenue: number;
  revenue_prev: number;
  profit_booking: number;
  additions: number;
  profit: number;
  profit_prev: number;
  collections: number;
  collections_prev: number;
  owed: number;
  owed_bookings: number;
  opening_owed: number;
  missing_cost: number;
  first_booking: string | null;
  last_booking: string | null;
};

export type MixRow = {
  segment: Segment;
  service: string;
  sales: number;
  bookings: number;
  revenue: number;
  profit_booking: number;
};

export type CustomersData = {
  from: string;
  to: string;
  as_of: string;
  owed_as_of: string;
  previous: { from: string; to: string };
  data_since: string | null;
  /** currencies with no automatic rate of their day: those amounts are left out */
  fx_missing: { currency: string; day: string }[];
  customers: CustomerRow[];
  mix: MixRow[];
  supplier_additions: number;
  supplier_additions_prev: number;
};

export type CustomerDetail = {
  id: string;
  name: string;
  segment: Segment;
  mode: "cash" | "credit";
  credit_limit: number | null;
  from: string;
  to: string;
  as_of: string;
  owed_as_of: string;
  months: {
    month: string;
    sales: number;
    bookings: number;
    revenue: number;
    profit: number;
    collections: number;
  }[];
  services: { service: string; sales: number; revenue: number; profit_booking: number }[];
  sellers: { user_id: string; name: string | null; sales: number; bookings: number }[];
  pay: { days: number | null; payments: number; since: string } | null;
  open: {
    rid: string;
    ref: string;
    currency: string;
    owed: number;
    egp: number | null;
    due_date: string | null;
    days_late: number | null;
  }[];
  opening_owed: number;
};

/** ±10% decides growing / shrinking (same band as «الكل» on the party page) */
export const MOVE_BAND = 0.1;

export type Move = "new" | "returned" | "growing" | "declining" | "stopped" | "steady" | "idle";

export const MOVE_LABEL: Record<Move, string> = {
  new: "عميل جديد",
  returned: "رجع يحجز",
  growing: "بيكبر",
  declining: "بيقل",
  stopped: "وقف في الفترة دي",
  steady: "ثابت",
  idle: "مفيش مبيعات",
};

/** how a customer moved vs the period just before, by sales */
export function moveOf(c: CustomerRow, from: string): Move {
  const now = c.sales;
  const prev = c.sales_prev;
  if (now > 0 && c.first_booking != null && c.first_booking >= from) return "new";
  if (now > 0 && prev <= 0) return "returned";
  if (now <= 0 && prev > 0) return "stopped";
  if (now <= 0) return "idle";
  const d = change(now, prev) ?? 0;
  if (d >= MOVE_BAND * 100) return "growing";
  if (d <= -MOVE_BAND * 100) return "declining";
  return "steady";
}

/** part ÷ whole in percent with one decimal; null when the whole is 0 */
export function pct(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((1000 * part) / whole) / 10;
}

/** change vs before in percent; null when there was nothing before */
export function change(now: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round((1000 * (now - prev)) / Math.abs(prev)) / 10;
}

export function margin(profit: number, revenue: number): number | null {
  return pct(profit, revenue);
}

export type Concentration = {
  customers: number;
  top1: number | null;
  top5: number | null;
  top1Profit: number | null;
  top5Profit: number | null;
  /** how many customers make 80% of sales */
  to80: number;
  level: "high" | "medium" | "low" | "none";
  top: { id: string; name: string; sales: number; share: number | null }[];
};

/** concentration of sales and profit among the customers who bought in the period */
export function concentration(rows: CustomerRow[]): Concentration {
  const buyers = rows.filter((r) => r.sales > 0).sort((a, b) => b.sales - a.sales);
  const total = buyers.reduce((s, r) => s + r.sales, 0);
  const byProfit = rows.filter((r) => r.profit > 0).sort((a, b) => b.profit - a.profit);
  // shares of the profit made by the customers who made one (losses would push a share above 100%)
  const totalProfit = byProfit.reduce((s, r) => s + r.profit, 0);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  let acc = 0;
  let to80 = 0;
  for (const r of buyers) {
    if (total > 0 && acc >= total * 0.8) break;
    acc += r.sales;
    to80 += 1;
  }
  const top1 = pct(buyers[0]?.sales ?? 0, total);
  const top5 = pct(sum(buyers.slice(0, 5).map((r) => r.sales)), total);
  return {
    customers: buyers.length,
    top1: buyers.length ? top1 : null,
    top5: buyers.length ? top5 : null,
    top1Profit: byProfit.length && totalProfit > 0 ? pct(byProfit[0]!.profit, totalProfit) : null,
    top5Profit:
      byProfit.length && totalProfit > 0
        ? pct(sum(byProfit.slice(0, 5).map((r) => r.profit)), totalProfit)
        : null,
    to80,
    level:
      !buyers.length || top1 == null
        ? "none"
        : top1 >= 30 || (top5 ?? 0) >= 70
          ? "high"
          : top1 >= 15 || (top5 ?? 0) >= 50
            ? "medium"
            : "low",
    top: buyers.slice(0, 5).map((r) => ({
      id: r.id,
      name: r.name,
      sales: r.sales,
      share: pct(r.sales, total),
    })),
  };
}

export type SegmentRow = {
  segment: Segment;
  customers: number;
  sales: number;
  sales_prev: number;
  bookings: number;
  revenue: number;
  profit: number;
  collections: number;
  owed: number;
};

const SEGMENT_ORDER: Segment[] = [
  "travel_agency",
  "staff_travel",
  "authority",
  "individual",
  "unclassified",
];

/** per customer type, from the customers' own figures (additions included in profit) */
export function bySegment(rows: CustomerRow[]): SegmentRow[] {
  const map = new Map<Segment, SegmentRow>();
  for (const r of rows) {
    const s = map.get(r.segment) ?? {
      segment: r.segment,
      customers: 0,
      sales: 0,
      sales_prev: 0,
      bookings: 0,
      revenue: 0,
      profit: 0,
      collections: 0,
      owed: 0,
    };
    if (r.sales > 0) s.customers += 1;
    s.sales += r.sales;
    s.sales_prev += r.sales_prev;
    s.bookings += r.bookings;
    s.revenue += r.revenue;
    s.profit += r.profit;
    s.collections += r.collections;
    s.owed += r.owed;
    map.set(r.segment, s);
  }
  return SEGMENT_ORDER.flatMap((k) => {
    const s = map.get(k);
    return s ? [s] : [];
  });
}

/** segments × services: the segments that bought, the services sold, and each cell */
export function mixGrid(mix: MixRow[]) {
  const segments = SEGMENT_ORDER.filter((s) => mix.some((m) => m.segment === s));
  const totals = new Map<string, number>();
  for (const m of mix) totals.set(m.service, (totals.get(m.service) ?? 0) + m.sales);
  const services = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const cell = (segment: Segment, service: string) =>
    mix.find((m) => m.segment === segment && m.service === service) ?? null;
  return { segments, services, cell };
}

export type SortKey =
  | "sales"
  | "profit"
  | "margin"
  | "collections"
  | "owed"
  | "bookings"
  | "change"
  | "last_booking";

export function sortValue(r: CustomerRow, key: SortKey): number {
  switch (key) {
    case "margin":
      return margin(r.profit, r.revenue) ?? -Infinity;
    case "change":
      return change(r.sales, r.sales_prev) ?? (r.sales > 0 ? Infinity : -Infinity);
    case "last_booking":
      return r.last_booking ? Date.parse(r.last_booking) : -Infinity;
    default:
      return r[key];
  }
}

export function sortRows(rows: CustomerRow[], key: SortKey, dir: "desc" | "asc"): CustomerRow[] {
  const k = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const d = sortValue(a, key) - sortValue(b, key);
    if (d !== 0 && !Number.isNaN(d)) return d * k;
    return a.name.localeCompare(b.name, "ar");
  });
}

export function filterRows(
  rows: CustomerRow[],
  f: { q: string; segment: Segment | ""; move: Move | "" },
  from: string,
): CustomerRow[] {
  const q = fold(f.q.trim());
  return rows.filter(
    (r) =>
      (!q || fold(r.name).includes(q)) &&
      (!f.segment || r.segment === f.segment) &&
      (!f.move || moveOf(r, from) === f.move),
  );
}

export type Movers = Record<
  "growing" | "declining" | "new" | "stopped" | "returned",
  CustomerRow[]
>;

/** who grows / shrinks / is new / stopped / came back, biggest change first */
export function movers(rows: CustomerRow[], from: string): Movers {
  const out: Movers = { growing: [], declining: [], new: [], stopped: [], returned: [] };
  for (const r of rows) {
    const m = moveOf(r, from);
    if (m === "growing" || m === "declining" || m === "new" || m === "stopped" || m === "returned")
      out[m].push(r);
  }
  const diff = (r: CustomerRow) => Math.abs(r.sales - r.sales_prev);
  for (const k of Object.keys(out) as (keyof Movers)[]) out[k].sort((a, b) => diff(b) - diff(a));
  return out;
}

/** company totals of the page, equal to «القيادة التنفيذية» (supplier-side additions added to profit) */
export function totals(d: CustomersData) {
  const sum = (k: keyof CustomerRow) =>
    d.customers.reduce((s, r) => s + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
  const profit = sum("profit") + d.supplier_additions;
  const revenue = sum("revenue");
  return {
    sales: sum("sales"),
    sales_prev: sum("sales_prev"),
    bookings: sum("bookings"),
    profit,
    profit_prev: sum("profit_prev") + d.supplier_additions_prev,
    revenue,
    margin: margin(profit, revenue),
    collections: sum("collections"),
    owed: sum("owed"),
    buyers: d.customers.filter((r) => r.sales > 0).length,
    buyers_prev: d.customers.filter((r) => r.sales_prev > 0).length,
  };
}
