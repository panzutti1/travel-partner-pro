// «تصدير Excel» and «طباعة التقرير» of the other income shown (owner 2026-12-05). Same rows as the table.
import { dateAr } from "@/features/operations/model";
import { INCOME_HEAD, incomeReportRows, incomeTotals, incomeWhy, type IncomeRow } from "./model";

type Meta = { from: string; to: string; company: string };

export async function incomeXlsx(rows: readonly IncomeRow[], m: Meta): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = m.company;
  const ws = wb.addWorksheet("إيرادات أخرى", { views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }] });
  const n = INCOME_HEAD.length;
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${m.company} — إيرادات أخرى من ${m.from} إلى ${m.to}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  const head = ws.getRow(3);
  INCOME_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A6F64" } };
    c.alignment = { horizontal: "center", vertical: "middle" };
  });
  incomeReportRows(rows).forEach((row, i) => {
    const r = ws.getRow(4 + i);
    row.forEach((v, j) => (r.getCell(j + 1).value = v));
    r.getCell(n).numFmt = "#,##0.00";
  });
  let at = 5 + rows.length;
  for (const [cur, v] of Object.entries(incomeTotals(rows))) {
    const r = ws.getRow(at++);
    r.getCell(n - 2).value = "الإجمالي (من غير الملغي)";
    r.getCell(n - 1).value = cur;
    r.getCell(n).value = v;
    r.getCell(n).numFmt = "#,##0.00";
    r.font = { bold: true };
  }
  [5, 12, 13, 26, 22, 36, 22, 16, 10, 8, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function printIncomeReport(rows: readonly IncomeRow[], m: Meta) {
  const w = window.open("", "_blank");
  if (!w) return;
  const totals = Object.entries(incomeTotals(rows))
    .map(([c, v]) => `${c} ${v.toLocaleString("en-US", { minimumFractionDigits: 2 })}`)
    .join(" · ");
  const body = rows
    .map(
      (r, i) => `<tr${r.status === "reversed" ? ' class="rev"' : ""}><td>${i + 1}</td><td>${esc(dateAr(r.date))}</td>
<td class="n">${esc(r.ref)}</td><td>${esc(r.account)}</td><td>${esc(r.payer || "—")}</td><td>${esc(incomeWhy(r))}</td>
<td>${esc(r.cash)}</td><td>${r.status === "reversed" ? "ملغي" : "معتمد"}</td>
<td class="n">${esc(r.currency)} ${r.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td></tr>`,
    )
    .join("");
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>إيرادات أخرى ${esc(m.from)} - ${esc(m.to)}</title>
<style>@page{size:A4 landscape;margin:12mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 10px;color:#5a7275;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:11px}th{background:#0a6f64;color:#fff;padding:6px;text-align:start}
td{padding:5px 6px;border-bottom:1px solid #d6e3e4}.n{direction:ltr;unicode-bidi:isolate;white-space:nowrap}
tr.rev{color:#999;text-decoration:line-through}.t{margin-top:10px;font-weight:700}</style></head><body>
<h1>${esc(m.company)} — إيرادات أخرى</h1><p>من ${esc(m.from)} إلى ${esc(m.to)} · ${rows.length} سند</p>
<table><thead><tr><th>#</th><th>التاريخ</th><th>رقم السند</th><th>البند</th><th>من مين</th><th>البيان</th>
<th>دخل على</th><th>الحالة</th><th>المبلغ</th></tr></thead><tbody>${body}</tbody></table>
<div class="t">الإجمالي (من غير الملغي): <span class="n">${esc(totals || "—")}</span></div>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}
