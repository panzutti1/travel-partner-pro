// Helpers for the «القيادة التنفيذية» look (owner 2026-11-29): the daily sales series beside the cumulative one,
// and the report export. Read-only: they only reshape figures the page already has.
import type { Overview } from "./api";
import { SEGMENT_LABEL, serviceLabel, share } from "./model";

/** sales per day (not summed), from the same records as the cumulative chart; null after the as-of day */
export function dailySeries(
  rows: { day?: string | null; egp?: number | null }[],
  from: string,
  until: string,
  periodEnd: string = until,
): { day: string; actual: number | null }[] {
  const byDay = new Map<string, number>();
  for (const r of rows) if (r.day) byDay.set(r.day, (byDay.get(r.day) ?? 0) + (r.egp ?? 0));
  const out: { day: string; actual: number | null }[] = [];
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${periodEnd}T00:00:00`);
  const total = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  for (let i = 0; i < total; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ day, actual: day <= until ? (byDay.get(day) ?? 0) : null });
  }
  return out;
}

type Row = [section: string, label: string, value: number | string | null | undefined];

/** every figure on the page as rows (section, label, value) — what «تصدير التقرير» writes */
export function overviewRows(d: Overview): Row[] {
  const rows: Row[] = [
    ["الفترة", "من", d.from],
    ["الفترة", "إلى", d.to],
    ["الفترة", "حتى تاريخ", d.as_of],
    ["المبيعات", "المبيعات التجارية", d.commercial_sales],
    ["المبيعات", "مؤكد من المورد", d.supplier_confirmed_sales],
    ["المبيعات", "مستني تأكيد المورد", d.sales_pending_supplier],
    ["المبيعات", "قيمة الملغي (لوحده)", d.sales_cancelled],
    ["المبيعات", "عدد الحجوزات", d.bookings_count],
    ["المبيعات", "عدد الخدمات", d.services_count],
    ["المبيعات", "عملاء جدد", d.new_customers],
    [
      "المبيعات",
      "متوسط قيمة الحجز",
      d.bookings_count ? Math.round(d.commercial_sales / d.bookings_count) : null,
    ],
  ];
  for (const s of d.by_segment.filter((x) => x.sales > 0))
    rows.push(["حسب نوع العميل", SEGMENT_LABEL[s.segment], s.sales]);
  for (const s of d.by_service.filter((x) => x.sales > 0))
    rows.push(["حسب نوع الخدمة", serviceLabel(s.service), s.sales]);
  for (const c of d.top_customers) rows.push(["أكبر العملاء", c.name, c.sales]);
  const p = d.profit;
  if (p) {
    rows.push(
      ["الربح", "مجمل الربح المحقق", p.profit_realized],
      ["الربح", "ربح الحجوزات", p.profit_booking],
      ["الربح", "صافي الإضافات", p.additions_net],
      ["الربح", "هامش الربح المحقق %", share(p.profit_realized, d.finance?.revenue_recognized)],
      ["الربح", "مجمل الربح المتوقع", p.profit_expected],
      ["الربح", "صافي أثر الإلغاء المعتمد", p.cancel_net_impact],
      ["الربح", "تغطية التكلفة %", p.cost_coverage],
    );
  }
  const f = d.finance;
  if (f) {
    rows.push(
      ["التحصيل", "التحصيل المؤكد", f.collections_confirmed],
      ["التحصيل", "تحويلات مستنية تأكيد", f.pending_transfer],
      ["التحصيل", "نقدية مستنية تأكيد الخزنة", f.pending_cashbox],
      ["التحصيل", "نسبة التحصيل %", f.collection_rate.rate],
    );
  }
  const r = d.receivables;
  if (r) {
    rows.push(
      ["حسابات العملاء", "بيتدفع عند مقدم الخدمة", r.paid_at_supplier_planned],
      ["حسابات العملاء", "مستحق الحجوزات", r.booking_level],
      ["حسابات العملاء", "افتتاحي وإضافات مفتوحة", r.adjustments_open],
      ["حسابات العملاء", "إجمالي حساب العملاء", r.whole_account],
      ["حسابات العملاء", "الفرق عن مستحق الحجوزات", r.difference],
    );
  }
  const s = d.payables;
  if (s) {
    rows.push(
      ["حسابات الموردين", "مستحق للموردين", s.booking_level],
      ["حسابات الموردين", "رصيدنا عند الموردين", s.free_balance],
      ["حسابات الموردين", "منه جديات راجعة", s.refunds_due],
      ["حسابات الموردين", "تأمين عند الموردين", s.insurance],
    );
  }
  if (d.cash) rows.push(["السيولة", "السيولة المؤكدة", d.cash.confirmed]);
  const c = d.completion;
  rows.push(
    ["حالة الحجوزات", "إجمالي الحجوزات", c.bookings],
    ["حالة الحجوزات", "مكتمل تشغيلياً", c.ops_done],
    ["حالة الحجوزات", "مكتمل مالياً", c.fin_settled ?? null],
    ["حالة الحجوزات", "مكتمل ومسوّى", c.completed ?? null],
  );
  return rows;
}

/** CSV with a BOM so Excel opens the Arabic correctly */
export function overviewCsv(d: Overview): string {
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [["القسم", "البند", "القيمة"], ...overviewRows(d)].map((r) =>
    r.map(cell).join(","),
  );
  return "﻿" + lines.join("\n");
}
