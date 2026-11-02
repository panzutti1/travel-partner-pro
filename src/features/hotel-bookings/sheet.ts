// «شيت الحجوزات»: filters, sorting, totals and the CSV export of the booking board — pure helpers.
import type { BoardRow } from "./api";
import { SERVICE_KINDS, type ServiceKindKey } from "./model";

/** hotel, or the service kind (flight, visa, …) */
export const typeOf = (r: Pick<BoardRow, "kind" | "service_kind">): string =>
  r.kind === "hotel" ? "hotel" : (r.service_kind ?? "other");

export const typeLabel = (t: string): string =>
  t === "hotel" ? "فندق" : t in SERVICE_KINDS ? SERVICE_KINDS[t as ServiceKindKey] : "خدمة";

export type PayFilter = "" | "unpaid" | "part" | "paid" | "over";
export type AlertFilter = "" | "names" | "pending" | "rejected" | "credit";
export type DateField = "start" | "created";

export type SheetFilters = {
  type: string;
  dateField: DateField;
  from: string;
  to: string;
  pay: PayFilter;
  staff: string;
  mode: "" | "cash" | "credit";
  alert: AlertFilter;
  currency: string;
};

export const emptyFilters = (): SheetFilters => ({
  type: "",
  dateField: "start",
  from: "",
  to: "",
  pay: "",
  staff: "",
  mode: "",
  alert: "",
  currency: "",
});

export const activeFilters = (f: SheetFilters): number =>
  [f.type, f.from, f.to, f.pay, f.staff, f.mode, f.alert, f.currency].filter(Boolean).length;

export function payState(
  r: Pick<BoardRow, "due" | "paid" | "outstanding">,
): Exclude<PayFilter, ""> {
  if (r.outstanding < 0) return "over";
  if (r.paid <= 0 && r.due > 0) return "unpaid";
  if (r.outstanding > 0) return "part";
  return "paid";
}

export const PAY_LABEL: Record<Exclude<PayFilter, "">, string> = {
  unpaid: "مش مدفوع",
  part: "مدفوع جزء",
  paid: "مدفوع كامل",
  over: "زيادة للعميل",
};

export const ALERT_LABEL: Record<Exclude<AlertFilter, "">, string> = {
  names: "أسماء ناقصة",
  pending: "تحويل مستني الحسابات",
  rejected: "تحويل مرفوض",
  credit: "تجاوز الحد الائتماني",
};

export function alertsOf(r: BoardRow): Exclude<AlertFilter, "">[] {
  const a: Exclude<AlertFilter, "">[] = [];
  if (!r.names_complete && r.stage !== "cancelled") a.push("names");
  if (r.pending_transfers > 0) a.push("pending");
  if (r.rejected_transfers > 0 && r.outstanding > 0) a.push("rejected");
  if (r.credit_hold) a.push("credit");
  return a;
}

const dayOf = (r: BoardRow, f: DateField) =>
  f === "created" ? (r.created_at ?? "").slice(0, 10) : (r.start_date ?? "");

export function filterRows(rows: readonly BoardRow[], f: SheetFilters): BoardRow[] {
  return rows.filter((r) => {
    if (f.type && typeOf(r) !== f.type) return false;
    const d = dayOf(r, f.dateField);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.pay && payState(r) !== f.pay) return false;
    if (f.staff && (r.created_by_name ?? "") !== f.staff) return false;
    if (f.mode && r.customer_mode !== f.mode) return false;
    if (f.alert && !alertsOf(r).includes(f.alert)) return false;
    if (f.currency && r.currency !== f.currency) return false;
    return true;
  });
}

export type SortKey =
  "ref" | "customer" | "type" | "start" | "due" | "paid" | "outstanding" | "created";
export type Sort = { key: SortKey; dir: 1 | -1 };

const sortVal = (r: BoardRow, k: SortKey): string | number => {
  switch (k) {
    case "ref":
      return r.ref;
    case "customer":
      return r.customer_name;
    case "type":
      return typeLabel(typeOf(r));
    case "start":
      return r.start_date ?? "";
    case "due":
      return r.due;
    case "paid":
      return r.paid;
    case "outstanding":
      return r.outstanding;
    case "created":
      return r.created_at ?? "";
  }
};

export function sortRows(rows: readonly BoardRow[], s: Sort): BoardRow[] {
  return [...rows].sort((a, b) => {
    const x = sortVal(a, s.key);
    const y = sortVal(b, s.key);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ar");
    return c * s.dir || a.ref.localeCompare(b.ref);
  });
}

/** Sums per currency: total, paid, remaining. */
export function sheetTotals(rows: readonly BoardRow[]) {
  const by: Record<string, { due: number; paid: number; outstanding: number; n: number }> = {};
  for (const r of rows) {
    const t = (by[r.currency] ??= { due: 0, paid: 0, outstanding: 0, n: 0 });
    t.due += r.due;
    t.paid += r.paid;
    t.outstanding += r.outstanding;
    t.n += 1;
  }
  for (const t of Object.values(by)) {
    t.due = Math.round(t.due * 100) / 100;
    t.paid = Math.round(t.paid * 100) / 100;
    t.outstanding = Math.round(t.outstanding * 100) / 100;
  }
  return by;
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV for Excel (UTF-8 with BOM so Arabic opens right). */
export function sheetCsv(rows: readonly BoardRow[]): string {
  const head = [
    "رقم الحجز",
    "النوع",
    "العميل",
    "التليفون",
    "الفندق / الخدمة",
    "تفاصيل",
    "من",
    "إلى",
    "ليالي",
    "غرف / أفراد",
    "العملة",
    "الإجمالي",
    "المدفوع",
    "المتبقي",
    "حالة الدفع",
    "رقم التأكيد",
    "تنبيهات",
    "أنشأه",
    "تاريخ الإنشاء",
  ];
  const lines = rows.map((r) =>
    [
      r.ref,
      typeLabel(typeOf(r)),
      r.customer_name,
      r.customer_phone,
      r.title,
      r.subtitle,
      r.start_date,
      r.end_date,
      r.kind === "hotel" ? r.nights : "",
      r.rooms_count,
      r.currency,
      r.due,
      r.paid,
      r.outstanding,
      PAY_LABEL[payState(r)],
      r.confirmation_no,
      alertsOf(r)
        .map((a) => ALERT_LABEL[a])
        .join(" / "),
      r.created_by_name,
      (r.created_at ?? "").slice(0, 10),
    ]
      .map(cell)
      .join(","),
  );
  return "﻿" + [head.map(cell).join(","), ...lines].join("\r\n");
}
