// «اكتمال الحجوزات» — pure helpers over public.strategy_completion (owner 2026-11-29): the three completion states
// (H1 / K5, never summed), why each booking is still open and the money behind it, grouped by reason / employee /
// customer / supplier / age.
import type { Segment } from "./api";

export type CompletionSupplier = {
  supplier_id: string;
  supplier: string;
  currency: string;
  status: string;
  payable: number;
  our_credit: number;
  planned: number;
  cost: number;
  paid: number;
};

export type CompletionRow = {
  bk: string;
  rid: string | null;
  ref: string | null;
  refs: string[];
  customer_id: string | null;
  customer: string | null;
  segment: Segment;
  seller_id: string | null;
  seller: string | null;
  services: string[];
  created: string;
  first_day: string | null;
  last_day: string | null;
  ops_done: boolean;
  fin_settled: boolean;
  reasons: string[];
  sales: number;
  /** what he still owes us on it, per currency floored at 0, in EGP */
  customer_owed: number;
  /** where he paid more than due (another currency), in EGP — never netted */
  customer_credit: number;
  customer_by_currency: { currency: string; owed: number }[];
  customer_due_date: string | null;
  pending: number;
  supplier_payable: number;
  our_credit: number;
  planned_at_supplier: number;
  suppliers: CompletionSupplier[];
  missing_cost: number;
};

export type CompletionData = {
  as_of: string;
  computed_at: string;
  data_since: string | null;
  bookings: CompletionRow[];
};

/** why a booking is not «مكتمل مالياً» yet (strat_private.booking_completion.open_reasons) */
export const OPEN_REASON: Record<string, string> = {
  customer_balance: "العميل لسه عليه فلوس",
  pending_check: "فلوس مستنية تأكيد الحسابات أو الخزنة",
  supplier_balance: "حساب المورد على الحجز مش مقفول",
  supplier_not_sent: "خدمة لسه ماتبعتتش للمورد",
  incomplete_cost: "تكلفة ناقصة",
  mixed_customers: "أكتر من عميل على نفس الحجز",
  cancellation_pending: "إلغاء مستني قرار",
  request_open: "طلب تحويل مفتوح",
  supplier_refund_due: "فلوس عند المورد مستحقة لينا",
  no_supplier_services: "خدمة لسه ماتبعتتش للمورد",
};
export const reasonLabel = (r: string) => OPEN_REASON[r] ?? r;

export type Tab = "done_open" | "running" | "closed";

export const TAB_LABEL: Record<Tab, string> = {
  done_open: "اتنفذت ولسه مش مقفولة",
  running: "لسه شغالة",
  closed: "مكتملة ومسوّاة",
};

export function tabOf(r: CompletionRow): Tab {
  if (r.ops_done && r.fin_settled) return "closed";
  if (r.ops_done) return "done_open";
  return "running";
}

/** the three labels, each as its own share of all live bookings (never summed — H1) */
export function states(rows: CompletionRow[]) {
  const n = rows.length;
  const pct = (k: number) => (n ? Math.round((1000 * k) / n) / 10 : null);
  const ops = rows.filter((r) => r.ops_done).length;
  const fin = rows.filter((r) => r.fin_settled).length;
  const both = rows.filter((r) => r.ops_done && r.fin_settled).length;
  return {
    bookings: n,
    ops,
    fin,
    both,
    opsPct: pct(ops),
    finPct: pct(fin),
    bothPct: pct(both),
  };
}

/** days since the booking's last service day (null while it hasn't come yet) */
export function ageDays(r: CompletionRow, today: string): number | null {
  if (!r.last_day) return null;
  const d = Math.round((Date.parse(today) - Date.parse(r.last_day)) / 86_400_000);
  return d >= 0 ? d : null;
}

export type AgeBucket = "upcoming" | "week" | "month" | "quarter" | "older";

export const AGE_LABEL: Record<AgeBucket, string> = {
  upcoming: "لسه الخدمة جاية / شغالة",
  week: "خلصت من أسبوع أو أقل",
  month: "من 8 لـ 30 يوم",
  quarter: "من 31 لـ 90 يوم",
  older: "أكتر من 90 يوم",
};

export function ageBucket(r: CompletionRow, today: string): AgeBucket {
  const d = ageDays(r, today);
  if (d == null) return "upcoming";
  if (d <= 7) return "week";
  if (d <= 30) return "month";
  if (d <= 90) return "quarter";
  return "older";
}

export type GroupBy = "reason" | "seller" | "customer" | "supplier" | "age";

export const GROUP_LABEL: Record<GroupBy, string> = {
  reason: "السبب",
  seller: "الموظف",
  customer: "العميل",
  supplier: "المورد",
  age: "قدم الحجز",
};

export type Group = {
  key: string;
  label: string;
  rows: CompletionRow[];
  customerOwed: number;
  supplierPayable: number;
};

const AGE_ORDER: AgeBucket[] = ["older", "quarter", "month", "week", "upcoming"];

/** rows into groups; a booking with two reasons / suppliers sits in both groups (the totals say so) */
export function groupRows(rows: CompletionRow[], by: GroupBy, today: string): Group[] {
  const map = new Map<string, Group>();
  const add = (key: string, label: string, r: CompletionRow) => {
    const g = map.get(key) ?? { key, label, rows: [], customerOwed: 0, supplierPayable: 0 };
    g.rows.push(r);
    g.customerOwed += r.customer_owed;
    g.supplierPayable += r.supplier_payable;
    map.set(key, g);
  };
  for (const r of rows) {
    if (by === "reason") {
      const reasons = [...new Set(r.reasons)];
      if (!reasons.length) add("none", "مفيش سبب — مقفولة مالياً", r);
      for (const x of reasons) add(x, reasonLabel(x), r);
    } else if (by === "seller") add(r.seller_id ?? "-", r.seller ?? "مش معروف", r);
    else if (by === "customer") add(r.customer_id ?? "-", r.customer ?? "مش معروف", r);
    else if (by === "supplier") {
      const open = r.suppliers.filter(
        (s) => s.payable > 0.005 || s.our_credit > 0.005 || s.planned > 0.005 || s.status !== "ok",
      );
      const seen = new Map(open.map((s) => [s.supplier_id, s.supplier] as const));
      if (!seen.size) add("-", "حساب المورد مقفول", r);
      for (const [id, name] of seen) add(id, name, r);
    } else {
      const b = ageBucket(r, today);
      add(b, AGE_LABEL[b], r);
    }
  }
  const out = [...map.values()];
  if (by === "age")
    return out.sort(
      (a, b) => AGE_ORDER.indexOf(a.key as AgeBucket) - AGE_ORDER.indexOf(b.key as AgeBucket),
    );
  return out.sort((a, b) => b.rows.length - a.rows.length || b.customerOwed - a.customerOwed);
}

/** totals of a list: what customers still owe us (positive part only), what we owe suppliers, money waiting a check */
export function moneyOf(rows: CompletionRow[]) {
  return {
    customerOwed: rows.reduce((s, r) => s + r.customer_owed, 0),
    supplierPayable: rows.reduce((s, r) => s + r.supplier_payable, 0),
    pending: rows.reduce((s, r) => s + r.pending, 0),
  };
}

// ── «كشف الحجوزات» look (owner 2026-11-30, reference screenshot): tabs, filters, cards, export ──
export type AuditTab = "all" | Tab;
export const AUDIT_TAB_LABEL: Record<AuditTab, string> = {
  all: "الكل",
  running: "لسه شغالة",
  done_open: "مكتملة جزئياً",
  closed: "مكتملة",
};
/** the badge on a booking card */
export const STATUS_WORD: Record<Tab, string> = {
  closed: "مكتمل",
  done_open: "مكتمل جزئياً",
  running: "لسه شغال",
};

export type MoneyState = "all" | "customer" | "supplier" | "pending" | "settled";
export const MONEY_LABEL: Record<MoneyState, string> = {
  all: "الكل",
  customer: "العميل لسه عليه",
  supplier: "علينا للمورد",
  pending: "فلوس مستنية التأكيد",
  settled: "فلوسه مقفولة",
};

export function moneyState(r: CompletionRow, s: MoneyState): boolean {
  if (s === "all") return true;
  if (s === "customer") return r.customer_owed > 0.005;
  if (s === "supplier") return r.supplier_payable > 0.005;
  if (s === "pending") return r.pending > 0.005;
  return r.fin_settled;
}

export type AuditFilter = { tab: AuditTab; seller: string; money: MoneyState; reason: string };

export function auditFilter(rows: CompletionRow[], f: AuditFilter): CompletionRow[] {
  return rows.filter(
    (r) =>
      (f.tab === "all" || tabOf(r) === f.tab) &&
      (f.seller === "all" || (r.seller_id ?? "-") === f.seller) &&
      moneyState(r, f.money) &&
      (f.reason === "all" ||
        (f.reason === "none" ? r.reasons.length === 0 : r.reasons.includes(f.reason))),
  );
}

/** a booking's cost per currency (what the suppliers charge us on it) */
export function costByCurrency(r: CompletionRow): { currency: string; cost: number }[] {
  const m = new Map<string, number>();
  for (const s of r.suppliers) m.set(s.currency, (m.get(s.currency) ?? 0) + s.cost);
  return [...m.entries()].map(([currency, cost]) => ({ currency, cost }));
}

/** the card's headline: its first open reason, or «مقفول» */
export function headline(r: CompletionRow): string {
  const x = r.reasons[0];
  if (x) return reasonLabel(x);
  return r.ops_done ? "الحجز اتنفذ وفلوسه مقفولة" : "الحجز لسه شغال وفلوسه مقفولة لحد دلوقتي";
}

const csvCell = (v: string | number | null | undefined) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function auditCsv(rows: CompletionRow[]): string {
  const head = [
    "رقم الحجز",
    "الحالة",
    "العميل",
    "الموظف",
    "تاريخ الحجز",
    "آخر يوم خدمة",
    "قيمة الحجز (EGP)",
    "العميل عليه (EGP)",
    "علينا للموردين (EGP)",
    "مستني تأكيد (EGP)",
    "الأسباب",
  ];
  const lines = rows.map((r) =>
    [
      r.ref,
      STATUS_WORD[tabOf(r)],
      r.customer,
      r.seller,
      r.created?.slice(0, 10),
      r.last_day,
      r.sales,
      r.customer_owed,
      r.supplier_payable,
      r.pending,
      [...new Set(r.reasons)].map(reasonLabel).join(" / "),
    ]
      .map(csvCell)
      .join(","),
  );
  return "﻿" + [head.join(","), ...lines].join("\n");
}
