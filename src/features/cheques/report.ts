// «تقرير الشيكات» for the accountant (owner 2026-12-01): every cheque of a period — customers' and ours to suppliers —
// as rows for Excel, with a summary per side, state and currency. Pure (the workbook is built in ChequesReport.tsx).
import type { Cheque } from "./api";
import type { SupplierCheque } from "./supplier-api";
import { BOUNCE_WAY_LABEL, SCQ_STATUS_LABEL, STATUS_LABEL } from "./model";

export type ReportFilter = { from: string; to: string; by: "due" | "created" };

const r2 = (n: number) => Math.round(n * 100) / 100;
const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : "");
const inRange = (d: string, f: ReportFilter) => (!f.from || d >= f.from) && (!f.to || d <= f.to);

export const CUSTOMER_HEAD = [
  "م",
  "المرجع",
  "رقم الشيك",
  "البنك",
  "الساحب",
  "العميل",
  "الحجز",
  "العملة",
  "المبلغ",
  "تاريخ الاستحقاق",
  "مسطّر",
  "الحالة",
  "اتودع في",
  "تاريخ الإيداع",
  "تاريخ الصرف",
  "سند القبض",
  "مرات الارتداد",
  "آخر ارتداد",
  "سبب الارتداد",
  "مصاريف ارتداد على العميل",
  "مظهّر لمورد",
  "اتسجل",
  "سجّله",
  "ملاحظات",
] as const;

export const SUPPLIER_HEAD = [
  "م",
  "المرجع",
  "النوع",
  "رقم الشيك",
  "من حساب / شيك العميل",
  "المورد",
  "يُصرف لأمر",
  "الحجز",
  "العملة",
  "المبلغ",
  "تاريخ الشيك",
  "الحالة",
  "تاريخ الصرف",
  "سند الصرف",
  "مرات الارتداد",
  "آخر ارتداد",
  "قرار المدير في الارتداد",
  "اتكتب",
  "كتبه",
  "ملاحظات",
] as const;

export type Cell = string | number;

export function customerRows(list: readonly Cheque[], f: ReportFilter): Cell[][] {
  return list
    .filter((c) => inRange(f.by === "due" ? c.due_date : day(c.at), f))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.ref.localeCompare(b.ref))
    .map((c, i) => [
      i + 1,
      c.ref,
      c.cheque_no,
      c.bank,
      c.drawer || c.party,
      c.party,
      c.booking ?? "المديونية كلها",
      c.currency,
      c.amount,
      c.due_date,
      c.crossed ? "أيوه" : "",
      STATUS_LABEL[c.status],
      c.account ?? "",
      day(c.deposited_on),
      day(c.cleared_on),
      c.receipt ?? "",
      c.bounce_count || "",
      day(c.bounced_on),
      c.bounce_reason ?? "",
      c.bounce_fee || "",
      c.status === "endorsed" ? (c.status_note ?? "أيوه") : "",
      day(c.at),
      c.by ?? "",
      c.status_note && c.status !== "endorsed" ? c.status_note : "",
    ]);
}

export function supplierRows(list: readonly SupplierCheque[], f: ReportFilter): Cell[][] {
  return list
    .filter((s) => inRange(f.by === "due" ? s.due_date : day(s.at), f))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.ref.localeCompare(b.ref))
    .map((s, i) => [
      i + 1,
      s.ref,
      s.kind === "own" ? "شيكنا" : "شيك عميل مظهّر",
      s.cheque_no,
      s.kind === "own" ? (s.account ?? "") : `${s.customer ?? ""} — ${s.bank}`,
      s.party,
      s.payee,
      s.booking ?? "حساب المورد",
      s.currency,
      s.amount,
      s.due_date,
      SCQ_STATUS_LABEL[s.status],
      day(s.cleared_on),
      s.document ?? "",
      s.bounce_count || "",
      day(s.bounced_on),
      s.bounce_way ? BOUNCE_WAY_LABEL[s.bounce_way] : "",
      day(s.at),
      s.by ?? "",
      [s.note, s.status_note].filter(Boolean).join(" — "),
    ]);
}

export type SummaryLine = {
  side: string;
  status: string;
  currency: string;
  count: number;
  amount: number;
};

/** Per side, state and currency: how many and how much (the first sheet). */
export function reportSummary(
  cust: readonly Cheque[],
  sup: readonly SupplierCheque[],
  f: ReportFilter,
): SummaryLine[] {
  const m = new Map<string, SummaryLine>();
  const add = (side: string, status: string, currency: string, amount: number) => {
    const k = `${side}|${status}|${currency}`;
    const x = m.get(k) ?? { side, status, currency, count: 0, amount: 0 };
    x.count += 1;
    x.amount = r2(x.amount + amount);
    m.set(k, x);
  };
  for (const c of cust)
    if (inRange(f.by === "due" ? c.due_date : day(c.at), f))
      add("شيكات العملاء", STATUS_LABEL[c.status], c.currency, c.amount);
  for (const s of sup)
    if (inRange(f.by === "due" ? s.due_date : day(s.at), f))
      add("شيكاتنا للموردين", SCQ_STATUS_LABEL[s.status], s.currency, s.amount);
  return [...m.values()];
}

export const reportFileName = (f: ReportFilter, today: string) =>
  `تقرير الشيكات - ${f.from || "من البداية"} إلى ${f.to || today}.xlsx`.replace(
    /[\\/:*?"<>|]+/g,
    "-",
  );
