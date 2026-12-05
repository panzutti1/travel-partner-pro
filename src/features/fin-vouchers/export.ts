// «تصدير Excel» / «طباعة التقرير» / «طباعة» of one voucher on «سندات القبض والصرف». Same rows as the table.
import { dateAr } from "@/features/operations/model";
import {
  VOUCHER_HEAD,
  accountText,
  kindText,
  partyText,
  voucherKpis,
  voucherReportRows,
  voucherState,
  voucherWhy,
  type Voucher,
} from "./model";

type Meta = { from: string; to: string; company: string };
const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const lines = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([c, v]) => `${c} ${fmt(v)}`)
    .join(" · ") || "—";

export async function vouchersXlsx(list: readonly Voucher[], m: Meta): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = m.company;
  const ws = wb.addWorksheet("سندات القبض والصرف", { views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }] });
  const n = VOUCHER_HEAD.length;
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${m.company} — سندات القبض والصرف من ${m.from} إلى ${m.to}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  const head = ws.getRow(3);
  VOUCHER_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A6F64" } };
    c.alignment = { horizontal: "center", vertical: "middle" };
  });
  voucherReportRows(list).forEach((row, i) => {
    const r = ws.getRow(4 + i);
    row.forEach((v, j) => (r.getCell(j + 1).value = v));
    r.getCell(n).numFmt = "#,##0.00";
  });
  const k = voucherKpis(list);
  let at = 5 + list.length;
  for (const [t, m2] of [
    ["إجمالي المقبوضات", k.in],
    ["إجمالي المدفوعات", k.out],
    ["صافي الحركة", k.net],
  ] as const)
    for (const [cur, v] of Object.entries(m2)) {
      const r = ws.getRow(at++);
      r.getCell(n - 2).value = t;
      r.getCell(n - 1).value = cur;
      r.getCell(n).value = v;
      r.getCell(n).numFmt = "#,##0.00";
      r.font = { bold: true };
    }
  [5, 14, 12, 20, 24, 26, 36, 16, 16, 12, 8, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const PRINT_CSS = `@page{size:A4 landscape;margin:12mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 10px;color:#5a7275;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:11px}th{background:#0a6f64;color:#fff;padding:6px;text-align:start}
td{padding:5px 6px;border-bottom:1px solid #d6e3e4;vertical-align:top}.n{direction:ltr;unicode-bidi:isolate;white-space:nowrap}
tr.rev{color:#999}.t{margin-top:10px;font-weight:700;font-size:12px}`;

export function printVouchersReport(list: readonly Voucher[], m: Meta) {
  const w = window.open("", "_blank");
  if (!w) return;
  const k = voucherKpis(list);
  const rows = list
    .map(
      (v, i) => `<tr${v.status !== "posted" ? ' class="rev"' : ""}><td>${i + 1}</td><td class="n">${esc(v.ref)}</td>
<td>${esc(dateAr(v.doc_date))}</td><td>${esc(kindText(v.kind))}</td><td>${esc(partyText(v))}</td><td>${esc(accountText(v))}</td>
<td>${esc(voucherWhy(v))}</td><td>${esc(voucherState(v).label)}</td><td class="n">${esc(v.currency)} ${fmt(v.amount)}</td></tr>`,
    )
    .join("");
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>سندات القبض والصرف ${esc(m.from)} - ${esc(m.to)}</title><style>${PRINT_CSS}</style></head><body>
<h1>${esc(m.company)} — سندات القبض والصرف</h1><p>من ${esc(m.from)} إلى ${esc(m.to)} · ${list.length} سند</p>
<table><thead><tr><th>#</th><th>رقم السند</th><th>التاريخ</th><th>النوع</th><th>الطرف</th><th>الخزنة / الحساب</th>
<th>البيان</th><th>الحالة</th><th>المبلغ</th></tr></thead><tbody>${rows}</tbody></table>
<div class="t">إجمالي المقبوضات: <span class="n">${esc(lines(k.in))}</span></div>
<div class="t">إجمالي المدفوعات: <span class="n">${esc(lines(k.out))}</span></div>
<div class="t">صافي الحركة: <span class="n">${esc(lines(k.net))}</span></div>
<p style="margin-top:8px">المقبوضات والمدفوعات من السندات المرحّلة بس؛ الدفع المباشر للفندق والتحويل بين الحسابات والرصيد الافتتاحي والقيود العكسية مش محسوبين.</p>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

/** one voucher on A4, for «طباعة» in the details panel */
export function printVoucher(
  v: Voucher,
  extra: { company: string; createdBy?: string | null; method?: string | null; bookings?: { ref: string; amount: number }[] },
) {
  const w = window.open("", "_blank");
  if (!w) return;
  const kv = (k: string, val: string) => (val ? `<tr><th>${esc(k)}</th><td>${val}</td></tr>` : "");
  const bk = (extra.bookings ?? [])
    .map((b) => `<span class="n">${esc(b.ref)}</span> (${esc(v.currency)} ${fmt(b.amount)})`)
    .join("، ");
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(v.ref)}</title>
<style>@page{size:A4;margin:16mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}
h1{font-size:20px;margin:0}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0a6f64;padding-bottom:8px;margin-bottom:14px}
.amt{font-size:26px;font-weight:800;margin:10px 0 14px}.n{direction:ltr;unicode-bidi:isolate}
table{width:100%;border-collapse:collapse;font-size:13px}th{width:30%;text-align:start;color:#5a7275;font-weight:600;padding:7px 4px;border-bottom:1px solid #e3ecec}
td{padding:7px 4px;border-bottom:1px solid #e3ecec;font-weight:700}.sig{display:flex;justify-content:space-between;margin-top:60px;font-size:13px}
.sig div{width:40%;border-top:1px solid #999;padding-top:6px;text-align:center}</style></head><body>
<div class="top"><div><h1>${esc(kindText(v.kind))}</h1><div>${esc(extra.company)}</div></div>
<div style="text-align:end"><b class="n" style="font-size:18px">${esc(v.ref)}</b><div>${esc(dateAr(v.doc_date))}</div></div></div>
<div class="amt n">${esc(v.currency)} ${fmt(v.amount)}</div>
<table>${kv("الحالة", esc(voucherState(v).label))}${kv("الطرف", esc(partyText(v)))}${kv("المورد / الفندق", esc(v.supplier_name ?? ""))}
${kv("الخزنة / الحساب", esc(accountText(v)))}${kv("طريقة الدفع", esc(extra.method ?? v.method_name ?? ""))}
${kv("رقم التحويل / المرجع", v.transfer_ref ? `<span class="n">${esc(v.transfer_ref)}</span>` : "")}
${kv("البيان", esc(voucherWhy(v)))}${kv("الحجوزات", bk)}${kv("سجّله", esc(extra.createdBy ?? ""))}
${kv("عكس للسند", v.reversal_of_ref ? `<span class="n">${esc(v.reversal_of_ref)}</span>` : "")}
${kv("اتعكس بالسند", v.reversed_by_ref ? `<span class="n">${esc(v.reversed_by_ref)}</span>` : "")}</table>
<div class="sig"><div>المستلم</div><div>المحاسب</div></div>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}
