// «تصدير Excel» and «طباعة التقرير» of the cash payments shown (owner 2026-12-05). Same rows as the table.
import { dateAr } from "@/features/operations/model";
import { PAYMENT_KIND, paymentFor, paymentState, paymentTotals, type CashPayment } from "./model";

type Meta = { from: string; to: string; company: string };

const HEAD = [
  "#",
  "تاريخ الإيصال",
  "رقم الإيصال",
  "النوع",
  "المستلم",
  "التليفون",
  "البيان / سبب الصرف",
  "الخزنة",
  "صرفه",
  "الحالة",
  "العملة",
  "المبلغ",
] as const;

export function paymentRows(list: readonly CashPayment[]): (string | number)[][] {
  return list.map((p, i) => [
    i + 1,
    p.date,
    p.ref,
    PAYMENT_KIND[p.kind],
    p.payee || p.party?.name || "",
    p.party?.phone ?? "",
    paymentFor(p),
    p.account,
    p.by ?? "",
    paymentState(p).label,
    p.currency,
    p.amount,
  ]);
}

export async function paymentsXlsx(list: readonly CashPayment[], m: Meta): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = m.company;
  const ws = wb.addWorksheet("إيصالات صرف نقدية", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }],
  });
  const n = HEAD.length;
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${m.company} — إيصالات صرف نقدية من ${m.from} إلى ${m.to}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  const head = ws.getRow(3);
  HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A6F64" } };
    c.alignment = { horizontal: "center", vertical: "middle" };
  });
  paymentRows(list).forEach((row, i) => {
    const r = ws.getRow(4 + i);
    row.forEach((v, j) => (r.getCell(j + 1).value = v));
    r.getCell(n).numFmt = "#,##0.00";
  });
  let at = 5 + list.length;
  for (const [cur, v] of Object.entries(paymentTotals(list))) {
    const r = ws.getRow(at++);
    r.getCell(n - 2).value = "الإجمالي (من غير الملغي)";
    r.getCell(n - 1).value = cur;
    r.getCell(n).value = v;
    r.getCell(n).numFmt = "#,##0.00";
    r.font = { bold: true };
  }
  [5, 12, 13, 14, 24, 15, 40, 20, 18, 10, 8, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

export function printPaymentsReport(list: readonly CashPayment[], m: Meta) {
  const w = window.open("", "_blank");
  if (!w) return;
  const totals = Object.entries(paymentTotals(list))
    .map(([c, v]) => `${c} ${v.toLocaleString("en-US", { minimumFractionDigits: 2 })}`)
    .join(" · ");
  const rows = list
    .map(
      (
        p,
        i,
      ) => `<tr${p.status === "reversed" ? ' class="rev"' : ""}><td>${i + 1}</td><td>${esc(dateAr(p.date))}</td>
<td class="n">${esc(p.ref)}</td><td>${esc(PAYMENT_KIND[p.kind])}</td><td>${esc(p.payee || p.party?.name || "")}</td>
<td>${esc(paymentFor(p))}</td><td>${esc(p.account)}</td><td>${esc(p.by ?? "")}</td><td>${esc(paymentState(p).label)}</td>
<td class="n">${esc(p.currency)} ${p.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td></tr>`,
    )
    .join("");
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>إيصالات صرف نقدية ${esc(m.from)} - ${esc(m.to)}</title>
<style>@page{size:A4 landscape;margin:12mm}body{font-family:"Cairo",Tahoma,sans-serif;color:#132c30}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 10px;color:#5a7275;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:11px}th{background:#0a6f64;color:#fff;padding:6px;text-align:start}
td{padding:5px 6px;border-bottom:1px solid #d6e3e4}.n{direction:ltr;unicode-bidi:isolate;white-space:nowrap}
tr.rev{color:#999;text-decoration:line-through}.t{margin-top:10px;font-weight:700}</style></head><body>
<h1>${esc(m.company)} — إيصالات صرف نقدية</h1><p>من ${esc(m.from)} إلى ${esc(m.to)} · ${list.length} إيصال</p>
<table><thead><tr><th>#</th><th>التاريخ</th><th>رقم الإيصال</th><th>النوع</th><th>المستلم</th><th>البيان</th><th>الخزنة</th>
<th>صرفه</th><th>الحالة</th><th>المبلغ</th></tr></thead><tbody>${rows}</tbody></table>
<div class="t">الإجمالي (من غير الملغي): <span class="n">${esc(totals || "—")}</span></div>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}
