// Pure helpers of «المركز المالي»: totals, change %, cumulative profit, moving average and the cash forecast curve.
import type { Forecast } from "@/features/receivables/model";
import type {
  CustomerRow,
  PositionAssets,
  PositionLiabilities,
  PositionPoint,
  ProfitDay,
  SupplierRow,
} from "./api";

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const sum = (o: object) =>
  r2(Object.values(o).reduce((s: number, v) => s + Number(v || 0), 0));

export const ASSET_LINES: { key: keyof PositionAssets; label: string }[] = [
  { key: "customers", label: "مديونية العملاء على حجوزات بدأت" },
  { key: "customers_opening", label: "مديونية العملاء (رصيد افتتاحي وإضافات)" },
  { key: "suppliers_held", label: "التأمين والرصيد والمقدم عند الموردين" },
  { key: "cash", label: "أرصدة البنوك والخزن" },
  { key: "custody", label: "عهد وسلف عند الموظفين" },
];
export const LIABILITY_LINES: { key: keyof PositionLiabilities; label: string }[] = [
  { key: "customers_credit", label: "رصيد العملاء عندنا (حر)" },
  { key: "customers_prepaid", label: "مقدم العملاء على حجوزات لسه ما بدأتش" },
  { key: "suppliers_owed", label: "علينا للموردين (زي صفحة المورد)" },
  { key: "suppliers_opening", label: "علينا للموردين (رصيد افتتاحي وإضافات)" },
  { key: "salaries", label: "مرتبات مستحقة" },
  { key: "taxes", label: "ضرائب مستحقة" },
  { key: "custody", label: "عهد وسلف علينا للموظفين" },
  { key: "partner_loan", label: "قرض من الشريك (مستر عاطف)" },
];

/** change in % from the first to the last value; null when the start is 0 */
export function changePct(first: number, last: number): number | null {
  if (!Number.isFinite(first) || Math.abs(first) < 0.005) return null;
  return Math.round(((last - first) / Math.abs(first)) * 1000) / 10;
}

export function lineChange(
  series: readonly PositionPoint[],
  key: "assets" | "liabilities" | "net",
) {
  if (series.length < 2)
    return { first: series[0]?.[key] ?? 0, last: series[0]?.[key] ?? 0, delta: 0, pct: null };
  const first = series[0]![key];
  const last = series[series.length - 1]![key];
  return { first, last, delta: r2(last - first), pct: changePct(first, last) };
}

export function cumulativeProfit(days: readonly ProfitDay[]) {
  let p = 0;
  let b = 0;
  return days.map((d) => {
    p = r2(p + d.profit);
    b += d.bookings;
    return { day: d.day, profit: d.profit, cumProfit: p, cumBookings: b, bookings: d.bookings };
  });
}

/** 7-day moving average of the daily profit */
export function withMovingAverage(days: readonly ProfitDay[], n = 7) {
  return days.map((d, i) => {
    const w = days.slice(Math.max(0, i - n + 1), i + 1);
    return { ...d, avg: r2(w.reduce((s, x) => s + x.profit, 0) / w.length) };
  });
}

/** profit of the last `n` days against the `n` days before them */
export function periodCompare(days: readonly ProfitDay[], n: number) {
  const last = days.slice(-n).reduce((s, d) => s + d.profit, 0);
  const prev = days.slice(-2 * n, -n).reduce((s, d) => s + d.profit, 0);
  return { last: r2(last), prev: r2(prev), pct: changePct(prev, last), hasPrev: days.length > n };
}

/**
 * Expected cash in the cashboxes and banks from today: today's balance, then collections from customers and
 * payments to suppliers ON BOOKINGS only (no debts, requests or fixed expenses), by their expected date.
 */
export function cashForecastCurve(f: Forecast, currency = "EGP") {
  const items = f.items.filter(
    (x) => x.currency === currency && (x.kind === "customer" || x.kind === "supplier"),
  );
  const byDay = new Map<string, { in: number; out: number }>();
  for (const x of items) {
    const e = byDay.get(x.date) ?? { in: 0, out: 0 };
    if (x.amount >= 0) e.in += x.amount;
    else e.out += -x.amount;
    byDay.set(x.date, e);
  }
  let bal = r2(Number(f.opening?.[currency] ?? 0));
  const out: { day: string; balance: number; in: number; out: number }[] = [
    { day: f.today, balance: bal, in: 0, out: 0 },
  ];
  for (const day of [...byDay.keys()].sort()) {
    const e = byDay.get(day)!;
    bal = r2(bal + e.in - e.out);
    out.push({ day, balance: bal, in: r2(e.in), out: r2(e.out) });
  }
  const totalIn = r2(items.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0));
  const totalOut = r2(-items.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0));
  const lowest = out.reduce((m, x) => (x.balance < m.balance ? x : m), out[0]!);
  return {
    curve: out,
    totalIn,
    totalOut,
    end: bal,
    lowest,
    opening: r2(Number(f.opening?.[currency] ?? 0)),
  };
}

export type PartyStatus = "pos" | "neg" | "zero";
/** sign of a party's net, with a 1-piastre tolerance */
export const partyStatus = (net: number): PartyStatus =>
  net > 0.004 ? "pos" : net < -0.004 ? "neg" : "zero";

/** search by name (case and Arabic hamza / ta-marbuta / alef-maqsura insensitive) + status filter */
export function filterParties<T extends { name: string; net: number }>(
  rows: readonly T[],
  q: string,
  status: PartyStatus | "all",
): T[] {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .trim();
  const needle = norm(q);
  return rows.filter(
    (r) =>
      (status === "all" || partyStatus(r.net) === status) &&
      (needle === "" || norm(r.name).includes(needle)),
  );
}

/** top tabs: the overview, and «التفاصيل» = the page with the customers / suppliers views */
/** «cash» = the treasuries board (`CashBoard`) inside this page (owner 2026-12-15: «يفتح في نفس الصفحة») */
export type PositionTab = "overview" | "details" | "cash" | "income" | "profit";
export type DetailView = "customers" | "suppliers" | "both";

/** one party that is both a customer and a supplier — same net as the «الكل» page (insurance is not netted) */
export type BothRow = {
  id: string;
  name: string;
  debt: number;
  credit: number;
  owed: number;
  balance: number;
  insurance: number;
  net: number;
};

/** split the lines into customers only / suppliers only / both, by what each party really has with us */
export function splitParties(customers: readonly CustomerRow[], suppliers: readonly SupplierRow[]) {
  const sup = new Map(suppliers.map((x) => [x.id, x]));
  const cus = new Map(customers.map((x) => [x.id, x]));
  const both: BothRow[] = [];
  for (const c of customers) {
    const s = sup.get(c.id);
    if (!s) continue;
    both.push({
      id: c.id,
      name: c.name,
      debt: c.debt,
      credit: c.credit,
      owed: s.owed,
      balance: s.balance,
      insurance: s.insurance,
      net: r2(c.debt - c.credit + s.balance - s.owed),
    });
  }
  both.sort((a, b) => b.net - a.net || a.name.localeCompare(b.name, "ar"));
  return {
    customersOnly: customers.filter((c) => !sup.has(c.id)),
    suppliersOnly: suppliers.filter((x) => !cus.has(x.id)),
    both,
  };
}

// ------------------------------------------------------------------ «التفاصيل» after netting (owner 2026-12-15)
// «عليه وليه عندنا؟ بنشيل ليه عندنا وعليه ويتخصم … الصفر ما يظهرش»: each party shows ONE amount after netting its two
// sides, and parties whose net is zero are not listed. Display only — the accounts and the cards are not touched.
const pos = (v: number) => r2(Math.max(v, 0));
const nonZero = <T extends { net: number }>(rows: readonly T[]) =>
  rows.filter((r) => partyStatus(r.net) !== "zero");

/** customers: debt − credit = one amount, debit (عليه) or credit (له عندنا) */
export type NetCustomerRow = CustomerRow & { owes: number; holds: number };
export function netCustomers(rows: readonly CustomerRow[]): NetCustomerRow[] {
  return nonZero(rows).map((r) => ({ ...r, owes: pos(r.net), holds: pos(-r.net) }));
}

/** suppliers: balance + advance we hold − what we owe = one amount; insurance stays apart and only joins the net */
export type NetSupplierRow = SupplierRow & { owe: number; left: number };
export function netSuppliers(rows: readonly SupplierRow[]): NetSupplierRow[] {
  return nonZero(rows).map((r) => {
    const rest = r2(r.balance - r.owed);
    return { ...r, owe: pos(-rest), left: pos(rest) };
  });
}

/** customer-suppliers: everything both ways = one amount (insurance not netted, like the «الكل» page) */
export type NetBothRow = BothRow & { ours: number; theirs: number };
export function netBoth(rows: readonly BothRow[]): NetBothRow[] {
  return nonZero(rows).map((r) => ({ ...r, ours: pos(r.net), theirs: pos(-r.net) }));
}

/** a party whose every figure is under 1 EGP (a rounding residue, e.g. MOHAMMAD YASIN: paid 40,000 on a
 *  39,999.99 booking → 0.01 credit) counts as zero IN THIS REPORT only (owner 2026-12-15) — the books keep it */
export const RESIDUE = 1;
export function dropResidue<T extends Record<string, unknown>>(row: T): T {
  const nums = Object.entries(row).filter(([, v]) => typeof v === "number") as [string, number][];
  if (!nums.length || nums.some(([, v]) => Math.abs(v) >= RESIDUE)) return row;
  const out: Record<string, unknown> = { ...row };
  for (const [k] of nums) out[k] = 0;
  return out as T;
}
