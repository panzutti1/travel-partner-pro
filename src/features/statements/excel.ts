// Excel statement: «الملخص»، «كشف الحساب»، «الحجوزات»، «التحويلات» — RTL, styled, with totals.
import type { Workbook, Worksheet } from "exceljs";
import type { StatementRow } from "@/features/finance/api";
import { DOC_KINDS } from "@/features/finance/model";
import type { StatementDetail } from "./api";
import { CHECK_LABEL, bookingRows, moveLabel, safeFile, totals } from "./model";

const GREEN = "FF1F4A33";
const LIME = "FFF1F9D2";
const LINE = "FFD7DED3";
const MONEY = "#,##0.00;[Red]-#,##0.00";
const border = { style: "thin" as const, color: { argb: LINE } };
const boxed = { top: border, left: border, bottom: border, right: border };

function sheet(wb: Workbook, name: string, widths: number[]): Worksheet {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 4 }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  ws.columns = widths.map((width) => ({ width }));
  return ws;
}

function title(ws: Worksheet, d: StatementDetail, text: string, cols: number) {
  ws.mergeCells(1, 1, 1, cols);
  ws.getCell(1, 1).value = `${text} — ${d.party.name} (${d.party.code}) — ${d.currency}`;
  ws.getCell(1, 1).font = { bold: true, size: 15, color: { argb: GREEN } };
  ws.mergeCells(2, 1, 2, cols);
  ws.getCell(2, 1).value =
    `الفترة: ${d.from ?? "من البداية"} ← ${d.to ?? "حتى اليوم"} · تاريخ الإصدار: ${d.generated_at.slice(0, 10)} · Valley X`;
  ws.getCell(2, 1).font = { color: { argb: "FF56655A" } };
  ws.getRow(1).height = 26;
}

function header(ws: Worksheet, row: number, labels: string[]) {
  const r = ws.getRow(row);
  labels.forEach((h, i) => {
    const c = r.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = boxed;
  });
  r.height = 30;
}

function body(
  ws: Worksheet,
  from: number,
  values: (string | number | null | undefined)[][],
  moneyCols: number[],
) {
  values.forEach((v, i) => {
    const r = ws.getRow(from + i);
    r.values = v;
    v.forEach((_, c) => {
      const cell = r.getCell(c + 1);
      cell.border = boxed;
      cell.alignment = { vertical: "top", horizontal: "right", wrapText: true };
      if (moneyCols.includes(c + 1)) cell.numFmt = MONEY;
    });
  });
}

function totalRow(
  ws: Worksheet,
  row: number,
  label: string,
  cells: Record<number, number>,
  cols: number,
) {
  const r = ws.getRow(row);
  r.getCell(1).value = label;
  for (let c = 1; c <= cols; c++) {
    const cell = r.getCell(c);
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIME } };
    cell.border = boxed;
  }
  for (const [c, v] of Object.entries(cells)) {
    r.getCell(Number(c)).value = v;
    r.getCell(Number(c)).numFmt = MONEY;
  }
}

export async function buildStatementWorkbook(
  d: StatementDetail,
  ledger: StatementRow[],
): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Valley X";
  wb.created = new Date();
  const t = totals(d);
  const cust = d.side === "customer";
  const closing = ledger.length ? Number(ledger[ledger.length - 1]?.balance ?? 0) : t.balance;

  // ---- summary
  const s = sheet(wb, "الملخص", [42, 42]);
  title(s, d, cust ? "كشف حساب عميل" : "كشف حساب مورد", 2);
  const facts: [string, string | number, boolean][] = [
    [cust ? "العميل" : "المورد", d.party.name, false],
    ["الكود", d.party.code, false],
    ["التليفون", d.party.phone ?? "—", false],
    ...(cust
      ? ([
          ["نوع التعامل", d.party.mode === "credit" ? "كريديت" : "كاش", false],
          ["الحد الائتماني", d.party.credit_limit, true],
        ] as [string, string | number, boolean][])
      : ([["مدة الدفع", `قبل الوصول بـ ${d.party.payment_days} يوم`, false]] as [
          string,
          string | number,
          boolean,
        ][])),
    ["عدد الحجوزات", t.bookings, false],
    ["عدد الغرف", t.rooms, false],
    [cust ? "إجمالي الحجوزات (المستحق عليه)" : "إجمالي التكلفة (مستحق له)", t.charged, true],
    [
      cust ? "إجمالي المحول منه لينا" : "إجمالي المحول مننا له",
      cust ? t.moneyIn : t.moneyOut,
      true,
    ],
    [cust ? "إجمالي المردود له" : "إجمالي المسترد منه", cust ? t.moneyOut : t.moneyIn, true],
    [
      closing >= 0
        ? cust
          ? "الرصيد: مستحق على العميل"
          : "الرصيد: مستحق للمورد"
        : "الرصيد: رصيد مقدم",
      Math.abs(closing),
      true,
    ],
  ];
  facts.forEach(([k, v, money], i) => {
    const r = s.getRow(4 + i);
    r.getCell(1).value = k;
    r.getCell(2).value = v;
    r.getCell(1).font = { bold: true, color: { argb: "FF56655A" } };
    for (const c of [1, 2]) {
      r.getCell(c).border = boxed;
      r.getCell(c).alignment = { horizontal: "right" };
    }
    if (money) r.getCell(2).numFmt = MONEY;
  });
  const last = s.getRow(4 + facts.length - 1);
  for (const c of [1, 2]) {
    last.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIME } };
    last.getCell(c).font = { bold: true, size: 13 };
  }

  // ---- ledger
  const l = sheet(wb, "كشف الحساب", [14, 14, 22, 50, 16, 16, 18]);
  title(l, d, "كشف الحساب", 7);
  header(l, 4, [
    "التاريخ",
    "المرجع",
    "البيان",
    "التفاصيل",
    cust ? "مدين (مستحق)" : "دائن (مستحق له)",
    cust ? "دائن (مدفوع)" : "مدين (مدفوع له)",
    "الرصيد",
  ]);
  body(
    l,
    5,
    ledger.map((r) => [
      r.entry_type === "opening" ? "" : r.entry_date,
      r.ref,
      r.entry_type === "opening"
        ? "رصيد ما قبل الفترة"
        : r.entry_type === "reservation"
          ? cust
            ? "حجز"
            : "تكلفة حجز"
          : r.entry_type === "pool_use"
            ? "خصم من رصيدنا / التأمين"
            : (DOC_KINDS[r.entry_type as keyof typeof DOC_KINDS] ?? r.entry_type),
      r.description,
      Number(r.charge) || null,
      Number(r.payment) || null,
      Number(r.balance),
    ]),
    [5, 6, 7],
  );
  totalRow(
    l,
    5 + ledger.length,
    "الإجمالي",
    {
      5: ledger.reduce((x, r) => x + Number(r.charge), 0),
      6: ledger.reduce((x, r) => x + Number(r.payment), 0),
      7: closing,
    },
    7,
  );

  // ---- bookings
  const b = sheet(wb, "الحجوزات", [
    13,
    14,
    ...(cust ? [] : [22]),
    12,
    26,
    13,
    13,
    8,
    13,
    12,
    7,
    46,
    14,
    15,
    15,
    15,
  ]);
  const bh = [
    "رقم الحجز",
    "الحالة",
    ...(cust ? [] : ["العميل"]),
    "الخدمة",
    "الفندق / الخدمة",
    "الدخول / التاريخ",
    "الخروج",
    "ليالي",
    "الوجبات",
    "نوع الغرفة",
    "العدد",
    "أسماء المستلمين",
    "رقم التأكيد",
    cust ? "الإجمالي" : "التكلفة",
    "المدفوع",
    "المتبقي",
  ];
  title(b, d, "الحجوزات", bh.length);
  header(b, 4, bh);
  const rows = bookingRows(d);
  const off = cust ? 0 : 1;
  body(
    b,
    5,
    rows.map((r) => [
      r.ref,
      r.status,
      ...(cust ? [] : [r.customer]),
      r.service,
      r.title,
      r.checkIn,
      r.checkOut,
      r.nights === "" ? null : r.nights,
      r.meal,
      r.roomType,
      r.qty === "" ? null : r.qty,
      r.names,
      r.confirmation,
      r.amount === "" ? null : r.amount,
      r.paid === "" ? null : r.paid,
      r.remaining === "" ? null : r.remaining,
    ]),
    [13 + off, 14 + off, 15 + off],
  );
  totalRow(
    b,
    5 + rows.length,
    "الإجمالي",
    { [13 + off]: t.charged, [14 + off]: t.allocated, [15 + off]: t.charged - t.allocated },
    bh.length,
  );

  // ---- money
  const m = sheet(wb, "التحويلات", [13, 14, 24, 12, 16, 18, 22, 22, 20, 30, 18, 30]);
  const mh = [
    "التاريخ",
    "المرجع",
    "النوع",
    "الاتجاه",
    "المبلغ",
    "طريقة الدفع",
    "الحساب / الخزينة",
    "رقم التحويل",
    "حالة التحويل",
    "على حجوزات",
    "سجله",
    "ملاحظات",
  ];
  title(m, d, "التحويلات والمدفوعات", mh.length);
  header(m, 4, mh);
  body(
    m,
    5,
    d.moves.map((x) => [
      x.date,
      x.ref,
      moveLabel(x, d.side),
      x.direction === "in" ? "لينا" : "مننا",
      Number(x.amount),
      x.method ?? "",
      x.account ?? "",
      x.transfer_ref || "",
      x.check ? CHECK_LABEL[x.check] : "",
      x.bookings.map((y) => `${y.ref} (${Number(y.amount).toLocaleString("en")})`).join("، "),
      x.by ?? "",
      [x.counterparty, x.notes].filter(Boolean).join(" — "),
    ]),
    [5],
  );
  totalRow(
    m,
    5 + d.moves.length,
    `لينا ${t.moneyIn.toLocaleString("en")} · مننا ${t.moneyOut.toLocaleString("en")}`,
    { 5: t.moneyIn - t.moneyOut },
    mh.length,
  );
  return wb;
}

export async function downloadStatement(d: StatementDetail, ledger: StatementRow[]) {
  const wb = await buildStatementWorkbook(d, ledger);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  // ASCII file name: browsers drop non-Latin names on blob downloads
  a.download = safeFile(
    `Statement-${d.party.code || "party"}-${d.currency}-${d.generated_at.slice(0, 10)}.xlsx`,
  );
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
