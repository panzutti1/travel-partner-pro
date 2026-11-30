// «أداء الموظفين» — pure helpers over public.strategy_staff / strategy_staff_detail (owner 2026-11-29): the sales
// staff compared together, the general managers apart («الإدارة», KPI-18), targets from the approved plan.
import { change, margin } from "./customers";

export type StaffTarget = {
  metric: string;
  title: string | null;
  target_cum: number | null;
  actual: number | null;
  pct: number | null;
  state: string;
};

export type StaffRow = {
  id: string | null;
  name: string;
  avatar: string | null;
  job_title: string | null;
  active: boolean;
  management: boolean;
  roles: string[];
  sales: number;
  sales_prev: number;
  bookings: number;
  bookings_prev: number;
  revenue: number;
  revenue_prev: number;
  profit: number;
  profit_prev: number;
  collections: number;
  collections_prev: number;
  owed: number;
  late_bookings: number;
  new_customers: number;
  new_customers_prev: number;
  customers: number;
  services: { service: string; sales: number }[];
  missing_cost: number;
  last_sale: string | null;
  targets: StaffTarget[];
};

export type StaffData = {
  from: string;
  to: string;
  as_of: string;
  owed_as_of: string;
  previous: { from: string; to: string };
  data_since: string | null;
  fx_missing: { currency: string; day: string }[];
  plan: { plan_id: string; name: string; version: number } | null;
  staff: StaffRow[];
  additions: number;
  additions_prev: number;
};

export type StaffDetail = {
  id: string;
  name: string;
  avatar: string | null;
  active: boolean;
  management: boolean;
  from: string;
  to: string;
  as_of: string;
  owed_as_of: string;
  months: {
    month: string;
    sales: number;
    bookings: number;
    profit: number;
    collections: number;
    new_customers: number;
  }[];
  customers: {
    id: string;
    name: string;
    segment: string;
    sales: number;
    profit: number;
    bookings: number;
    new: boolean;
  }[];
  services: { service: string; sales: number; revenue: number; profit: number }[];
  open: {
    rid: string;
    ref: string;
    customer: string;
    currency: string;
    owed: number;
    due_date: string | null;
    days_late: number | null;
  }[];
  plan: { plan_id: string; name: string; version: number } | null;
  targets: StaffTarget[];
};

/** the plan's achievement of one employee: weighted by nothing, the plain average of his measured splits (≤ 100 each) */
export function targetScore(t: StaffTarget[]): number | null {
  const m = t.filter((x) => x.state === "measured" && x.pct != null);
  if (!m.length) return null;
  const s = m.reduce((a, x) => a + Math.min(100, Math.max(0, x.pct ?? 0)), 0);
  return Math.round((10 * s) / m.length) / 10;
}

/** sales staff (compared together) and management (apart) */
export function splitStaff(rows: StaffRow[]): { staff: StaffRow[]; management: StaffRow[] } {
  return {
    staff: rows.filter((r) => !r.management),
    management: rows.filter((r) => r.management),
  };
}

export type StaffSortKey =
  | "sales"
  | "change"
  | "bookings"
  | "profit"
  | "margin"
  | "collections"
  | "owed"
  | "new_customers"
  | "target";

export function staffSortValue(r: StaffRow, key: StaffSortKey): number {
  switch (key) {
    case "margin":
      return margin(r.profit, r.revenue) ?? -Infinity;
    case "change":
      return change(r.sales, r.sales_prev) ?? (r.sales > 0 ? Infinity : -Infinity);
    case "target":
      return targetScore(r.targets) ?? -Infinity;
    default:
      return r[key];
  }
}

export function sortStaff(rows: StaffRow[], key: StaffSortKey, dir: "desc" | "asc"): StaffRow[] {
  const k = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const d = staffSortValue(a, key) - staffSortValue(b, key);
    if (d !== 0 && !Number.isNaN(d)) return d * k;
    return a.name.localeCompare(b.name, "ar");
  });
}

/** company totals: Σ employees + the additions on the accounts (= «القيادة التنفيذية») */
export function staffTotals(d: StaffData) {
  const sum = (
    k:
      | "sales"
      | "sales_prev"
      | "bookings"
      | "revenue"
      | "profit"
      | "profit_prev"
      | "collections"
      | "owed"
      | "new_customers",
  ) => d.staff.reduce((s, r) => s + r[k], 0);
  const profit = sum("profit") + d.additions;
  const revenue = sum("revenue");
  return {
    sales: sum("sales"),
    sales_prev: sum("sales_prev"),
    bookings: sum("bookings"),
    profit,
    profit_prev: sum("profit_prev") + d.additions_prev,
    margin: margin(profit, revenue),
    collections: sum("collections"),
    owed: sum("owed"),
    new_customers: sum("new_customers"),
    /** sales staff who sold (the general managers apart) */
    sellers: d.staff.filter((r) => !r.management && r.sales > 0).length,
  };
}

/** each employee's share of the company's sales */
export function shareOf(r: StaffRow, rows: StaffRow[]): number | null {
  const all = rows.reduce((s, x) => s + x.sales, 0);
  if (!all) return null;
  return Math.round((1000 * r.sales) / all) / 10;
}

// ── page filters (owner 2026-11-30, reference «أداء الموظفين»): department + employee, on the server's answer ──
export type StaffDept = "all" | "sales" | "management";
export const DEPT_LABEL: Record<StaffDept, string> = {
  all: "جميع الأقسام",
  sales: "المبيعات",
  management: "الإدارة",
};

export function filterStaff(rows: StaffRow[], dept: StaffDept, employee: string): StaffRow[] {
  return rows.filter(
    (r) =>
      (dept === "all" || (dept === "management" ? r.management : !r.management)) &&
      (employee === "all" || r.id === employee),
  );
}

/**
 * the six cards of the reference over the shown employees. The additions on the accounts belong to no employee,
 * so they count only when nobody is filtered out (then profit / margin = «القيادة التنفيذية»).
 */
export function cardTotals(rows: StaffRow[], additions: { now: number; prev: number } | null) {
  const sum = (
    k:
      | "sales"
      | "sales_prev"
      | "revenue"
      | "revenue_prev"
      | "profit"
      | "profit_prev"
      | "collections"
      | "collections_prev"
      | "new_customers"
      | "new_customers_prev",
  ) => rows.reduce((s, r) => s + r[k], 0);
  const profit = sum("profit") + (additions?.now ?? 0);
  const profitPrev = sum("profit_prev") + (additions?.prev ?? 0);
  const m = margin(profit, sum("revenue"));
  const mPrev = margin(profitPrev, sum("revenue_prev"));
  const scores = rows.map((r) => targetScore(r.targets)).filter((x): x is number => x != null);
  return {
    sellers: rows.filter((r) => !r.management).length,
    sales: sum("sales"),
    sales_prev: sum("sales_prev"),
    /** plain average of the employees who have measured targets in the approved plan; null = nobody */
    target: scores.length
      ? Math.round((10 * scores.reduce((a, x) => a + x, 0)) / scores.length) / 10
      : null,
    targeted: scores.length,
    margin: m,
    /** change in points (not %) */
    margin_points: m != null && mPrev != null ? Math.round((m - mPrev) * 10) / 10 : null,
    collections: sum("collections"),
    collections_prev: sum("collections_prev"),
    new_customers: sum("new_customers"),
    new_customers_prev: sum("new_customers_prev"),
  };
}
