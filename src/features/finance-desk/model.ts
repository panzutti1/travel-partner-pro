// Finance desk: pure helpers for «لوحة الحسابات», «تحصيل الحجوزات» and «مستحقات الدفع».
import type { BoardRow } from "@/features/hotel-bookings/api";
import type { Payable } from "./api";

export type DueBucket = "overdue" | "today" | "week" | "later";
export const BUCKET_LABEL: Record<DueBucket, string> = {
  overdue: "متأخر",
  today: "النهارده",
  week: "خلال أسبوع",
  later: "بعد كده",
};

const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const daysBetween = (from: string, to: string) =>
  Math.round((day(to) - day(from)) / 86_400_000);

export function dueBucket(due: string, today: string): DueBucket {
  const d = daysBetween(today, due);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  if (d <= 7) return "week";
  return "later";
}

/** "متأخر 3 أيام" / "النهارده" / "بعد 5 أيام" */
export function dueText(due: string, today: string): string {
  const d = daysBetween(today, due);
  if (d === 0) return "النهارده";
  if (d === 1) return "بكرة";
  if (d === -1) return "متأخر يوم";
  return d < 0 ? `متأخر ${-d} يوم` : `بعد ${d} يوم`;
}

/** Totals per currency: { EGP: 1200, USD: 30 } */
export function byCurrency<T>(rows: readonly T[], cur: (r: T) => string, val: (r: T) => number) {
  const out: Record<string, number> = {};
  for (const r of rows) out[cur(r)] = (out[cur(r)] ?? 0) + val(r);
  return out;
}

export type SupplierGroup = {
  key: string;
  supplierId: string;
  name: string;
  phone: string;
  terms: number;
  currency: string;
  remaining: number;
  requested: number;
  overdue: number;
  nextDue: string;
  worst: DueBucket;
  rows: Payable[];
};

const ORDER: DueBucket[] = ["overdue", "today", "week", "later"];

/** One card per supplier and currency, the most urgent first. */
export function groupPayables(rows: readonly Payable[], today: string): SupplierGroup[] {
  const m = new Map<string, SupplierGroup>();
  for (const r of rows) {
    const key = `${r.supplier_id}:${r.currency}`;
    const b = dueBucket(r.due_date, today);
    let g = m.get(key);
    if (!g) {
      g = {
        key,
        supplierId: r.supplier_id,
        name: r.supplier_name,
        phone: r.supplier_phone ?? "",
        terms: r.terms_days ?? 3,
        currency: r.currency,
        remaining: 0,
        requested: 0,
        overdue: 0,
        nextDue: r.due_date,
        worst: b,
        rows: [],
      };
      m.set(key, g);
    }
    g.rows.push(r);
    g.remaining += r.remaining;
    g.requested += r.requested;
    if (b === "overdue") g.overdue += r.remaining;
    if (r.due_date < g.nextDue) g.nextDue = r.due_date;
    if (ORDER.indexOf(b) < ORDER.indexOf(g.worst)) g.worst = b;
  }
  return [...m.values()]
    .map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => a.due_date.localeCompare(b.due_date)) }))
    .sort(
      (a, b) =>
        ORDER.indexOf(a.worst) - ORDER.indexOf(b.worst) || a.nextDue.localeCompare(b.nextDue),
    );
}

export type CollectTab = "due" | "late" | "refund";
export const COLLECT_TABS: { key: CollectTab; label: string }[] = [
  { key: "due", label: "مطلوب تحصيل" },
  { key: "late", label: "متأخر" },
  { key: "refund", label: "مطلوب رد للعميل" },
];

const SENT = new Set(["hotel_confirmation", "confirmed", "checked_in"]);

/** Money the customer still owes on a booking already sent to the hotel/supplier. */
export const owes = (r: BoardRow) => SENT.has(r.stage) && r.outstanding > 0.005;
/** …and the stay/service already started. */
export const late = (r: BoardRow, today: string) => owes(r) && r.start_date <= today;
export const refundDue = (r: BoardRow) => r.section === "refund";

export function collectRows(rows: readonly BoardRow[], tab: CollectTab, today: string): BoardRow[] {
  const f = tab === "due" ? owes : tab === "late" ? (r: BoardRow) => late(r, today) : refundDue;
  return rows
    .filter(f)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.ref.localeCompare(b.ref));
}
