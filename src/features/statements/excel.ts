// Excel statement: «الملخص»، «كشف الحساب»، «الحجوزات»، «التحويلات» — RTL, styled, with totals.
import type { Workbook, Worksheet } from "exceljs";
import type { StatementRow } from "@/features/finance/api";
import { DOC_KINDS } from "@/features/finance/model";
import type { StatementDetail } from "./api";
import { CHECK_LABEL, bookingRows, moveLabel, totals } from "./model";
import {
  WORDS,
  countsText,
  countText,
  customerBookings,
  customerFileName,
  customerMoney,
  dmy,
  period,
} from "./customer-sheet";
import { isDiscount, isWht, counts } from "./paper";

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
  company = "",
): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company || "Valley X";
  wb.created = new Date();
  if (d.side === "customer") return customerWorkbook(wb, d, ledger, company);
  const t = totals(d);
  const cust = (d.side as string) === "customer"; // supplier path (customers return above)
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
          : r.entry_type === "pool_move"
            ? "تحويل بين الرصيد والتأمين"
            : r.entry_type === "pool_use"
              ? "خصم من رصيدنا / التأمين"
              : r.entry_type === "addition"
                ? "إضافة"
                : r.entry_type === "opening_due"
                  ? "رصيد افتتاحي"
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
  const b = sheet(wb, "الحجوزات", [13, 14, 12, 26, 13, 13, 8, 13, 12, 7, 46, 14, 15, 15, 15]);
  const bh = [
    "رقم الحجز",
    "الحالة",
    // never the customer's name on a supplier's file (owner 2026-12-02: «ممكن يسرق عملاء مننا»)
    "الخدمة",
    "الفندق / الخدمة",
    "الدخول / التاريخ",
    "الخروج",
    "ليالي",
    "الوجبات",
    "نوع الغرفة / الوحدة",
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
  const off = 0;
  body(
    b,
    5,
    rows.map((r) => [
      r.ref,
      r.status,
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

  moneySheet(wb, d, t);
  return wb;
}

export async function downloadStatement(d: StatementDetail, ledger: StatementRow[], company = "") {
  const wb = await buildStatementWorkbook(d, ledger, company);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  // «<customer name> - كشف حساب Statement - من … إلى ….xlsx» (owner 2026-11-20)
  a.download = customerFileName(d, d.generated_at.slice(0, 10), "xlsx");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function moneySheet(wb: Workbook, d: StatementDetail, t: ReturnType<typeof totals>) {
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
}

/** «2026-11-20» → a date cell value (UTC midnight), '' → null */
const day = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null;
const fill = (argb: string) => ({
  type: "pattern" as const,
  pattern: "solid" as const,
  fgColor: { argb },
});

/** The customer's statement (owner 2026-11-20): «الملخص», «الحجوزات» (a row per room), «التحويلات». */
function customerWorkbook(
  wb: Workbook,
  d: StatementDetail,
  ledger: StatementRow[],
  company: string,
): Workbook {
  const today = d.generated_at.slice(0, 10);
  const p = period(d, today);
  const t = totals(d);
  const books = customerBookings(d);
  const opening = Number(ledger.find((r) => r.entry_type === "opening")?.balance ?? 0);
  const closing = ledger.length ? Number(ledger[ledger.length - 1]?.balance ?? 0) : t.balance;
  const discounts = d.moves
    .filter((m) => counts(m, "customer") && isDiscount(m) && m.direction === "in")
    .reduce((x, m) => x + Number(m.amount), 0);
  const wht = d.moves
    .filter((m) => counts(m, "customer") && isWht(m) && m.direction === "in")
    .reduce((x, m) => x + Number(m.amount), 0);
  const additions = ledger
    .filter((r) => r.entry_type === "addition")
    .reduce((x, r) => x + (Number(r.charge) || 0), 0);
  const openingDue = ledger
    .filter((r) => r.entry_type === "opening_due")
    .reduce((x, r) => x + (Number(r.charge) || 0), 0);
  // rooms, seats, tickets… each in its own word (owner 2026-11-25)
  const rooms = countsText(books.flatMap((bk) => bk.rows)) || "0";
  const head = (ws: Worksheet, text: string, cols: number) => {
    ws.mergeCells(1, 1, 1, cols);
    ws.getCell(1, 1).value = `${text} — ${d.party.name}`;
    ws.getCell(1, 1).font = { bold: true, size: 15, color: { argb: GREEN } };
    ws.mergeCells(2, 1, 2, cols);
    ws.getCell(2, 1).value = [
      `${WORDS.period}: من ${dmy(p.from)} إلى ${dmy(p.to)}`,
      `تاريخ الإصدار: ${dmy(today)}`,
      `العملة: ${d.currency}`,
      company,
    ]
      .filter(Boolean)
      .join(" · ");
    ws.getCell(2, 1).font = { color: { argb: "FF56655A" } };
    ws.getRow(1).height = 26;
  };

  // ---- summary
  const s = sheet(wb, "الملخص", [44, 40]);
  head(s, WORDS.title, 2);
  const facts: [string, string | number, boolean][] = [
    [WORDS.customer, d.party.name, false],
    [WORDS.code, d.party.code, false],
    [WORDS.phone, d.party.phone ?? "—", false],
    [WORDS.period, `من ${dmy(p.from)} إلى ${dmy(p.to)}`, false],
    [WORDS.bookings, t.bookings, false],
    ["العدد", rooms, false],
    ...(Math.abs(opening) > 0.005
      ? ([[WORDS.opening, opening, true]] as [string, number, boolean][])
      : []),
    ...(openingDue ? ([[WORDS.openingDue, openingDue, true]] as [string, number, boolean][]) : []),
    [WORDS.charged, t.charged, true],
    [WORDS.paid, t.moneyIn - discounts - wht, true],
    ...(discounts ? ([[WORDS.discounts, discounts, true]] as [string, number, boolean][]) : []),
    ...(wht ? ([[WORDS.wht, wht, true]] as [string, number, boolean][]) : []),
    ...(additions ? ([[WORDS.additions, additions, true]] as [string, number, boolean][]) : []),
    [WORDS.refunded, t.moneyOut, true],
    [closing >= -0.005 ? WORDS.owe : WORDS.credit, Math.abs(closing), true],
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
    last.getCell(c).fill = fill(LIME);
    last.getCell(c).font = { bold: true, size: 13 };
  }

  // ---- bookings: one row per room; how it was paid = the way + the day (+ the amount when paid in parts)
  const MAX_PAYS = 6;
  const groups = Math.min(MAX_PAYS, Math.max(1, ...books.map((x) => x.pays.length)));
  const payHead =
    groups === 1
      ? ["طريقة الدفع", "تاريخ الدفع"]
      : Array.from({ length: groups }, (_, k) => [
          `طريقة الدفعة ${k + 1}`,
          `تاريخ الدفعة ${k + 1}`,
          `مبلغ الدفعة ${k + 1}`,
        ]).flat();
  const per = groups === 1 ? 2 : 3;
  const H = [
    "م",
    "رقم الحجز",
    "اسم مستلم الخدمة",
    "الخدمة",
    "الفندق / الخدمة",
    "تاريخ الدخول",
    "تاريخ الخروج",
    "نوع الغرفة / الخدمة",
    "العدد",
    "عدد الليالي",
    "الوجبات",
    "الإجمالي",
    "المدفوع",
    "المتبقي",
    ...payHead,
    "ميعاد سداد الباقي",
  ];
  const PAY0 = 15;
  const DUE = H.length;
  const b = sheet(wb, "الحجوزات", [
    6,
    13,
    30,
    13,
    30,
    13,
    13,
    14,
    12,
    9,
    14,
    15,
    15,
    15,
    ...Array.from({ length: groups }, () => (per === 2 ? [20, 13] : [20, 13, 14])).flat(),
    15,
  ]);
  head(b, "الحجوزات", H.length);
  header(b, 4, H);
  let row = 5;
  let n = 0;
  const BAND = "FFF6F8F4";
  books.forEach((bk, bi) => {
    const start = row;
    for (const r of bk.rows) {
      n += 1;
      const x = b.getRow(row);
      x.values = [
        n,
        bk.ref,
        r.name || (r.extra ? "" : "—"),
        r.service,
        r.title,
        day(r.checkIn),
        day(r.checkOut),
        r.roomType,
        countText(r.rooms, r.countWord) || null,
        r.nights,
        r.meal,
        r.total,
        r.paid,
        r.remaining,
      ];
      for (let c = 1; c <= H.length; c++) {
        const cell = x.getCell(c);
        cell.border = boxed;
        cell.alignment = {
          vertical: "top",
          horizontal: c <= 2 || (c >= 9 && c <= 10) ? "center" : "right",
          wrapText: true,
        };
        if (bi % 2) cell.fill = fill(BAND);
        if (c === 6 || c === 7 || c === DUE) cell.numFmt = "dd/mm/yyyy";
        if (c >= 12 && c <= 14) cell.numFmt = MONEY;
        if (c >= PAY0 && c < DUE) {
          const k = (c - PAY0) % per;
          if (k === 1) cell.numFmt = "dd/mm/yyyy";
          if (k === 2) cell.numFmt = MONEY;
        }
      }
      row += 1;
    }
    // the payments and the due date once for all the booking's rows
    const shown = bk.pays.slice(0, groups);
    shown.forEach((p, k) => {
      const c = PAY0 + k * per;
      b.getCell(start, c).value =
        k === groups - 1 && bk.pays.length > groups
          ? `${p.way} (+${bk.pays.length - groups} دفعات أخرى — انظر صفحة التحويلات)`
          : p.way;
      b.getCell(start, c + 1).value = day(p.date);
      if (per === 3) b.getCell(start, c + 2).value = p.refund ? -p.amount : p.amount;
    });
    if (!shown.length) b.getCell(start, PAY0).value = "لم يتم السداد";
    b.getCell(start, DUE).value = bk.due ? day(bk.due) : null;
    const merge = [2, ...Array.from({ length: DUE - PAY0 + 1 }, (_, k) => PAY0 + k)];
    if (row - 1 > start) for (const c of merge) b.mergeCells(start, c, row - 1, c);
    b.getCell(start, 2).alignment = { vertical: "middle", horizontal: "center" };
    b.getCell(start, 2).font = { bold: true };
  });
  const sum = (k: "total" | "paid" | "remaining") =>
    books.reduce((x, bk) => x + bk.rows.reduce((y, r) => y + r[k], 0), 0);
  totalRow(
    b,
    row,
    "الإجمالي",
    { 12: sum("total"), 13: sum("paid"), 14: sum("remaining") },
    H.length,
  );
  b.getCell(row, 9).value = rooms;

  // ---- money: what counts only (owner 2026-11-20)
  const MH = [
    "م",
    "تاريخ الدفع",
    "المرجع",
    "النوع",
    "الحركة",
    "المبلغ",
    "طريقة الدفع",
    "الحساب المحوَّل عليه",
    "رقم التحويل",
    "ملاحظات",
  ];
  const m = sheet(wb, "التحويلات", [6, 13, 14, 16, 12, 16, 20, 24, 22, 36]);
  head(m, "التحويلات والمدفوعات", MH.length);
  header(m, 4, MH);
  const money = customerMoney(d);
  money.forEach((x, i) => {
    const r = m.getRow(5 + i);
    r.values = [
      i + 1,
      day(x.date),
      x.ref,
      x.doc,
      x.move,
      x.refund ? -x.amount : x.amount,
      x.way,
      x.account,
      x.transferRef,
      x.notes,
    ];
    for (let c = 1; c <= MH.length; c++) {
      const cell = r.getCell(c);
      cell.border = boxed;
      cell.alignment = { vertical: "top", horizontal: c <= 3 ? "center" : "right", wrapText: true };
      if (c === 2) cell.numFmt = "dd/mm/yyyy";
      if (c === 6) cell.numFmt = MONEY;
    }
  });
  const inSum = money.filter((x) => !x.refund).reduce((a, x) => a + x.amount, 0);
  const outSum = money.filter((x) => x.refund).reduce((a, x) => a + x.amount, 0);
  totalRow(
    m,
    5 + money.length,
    outSum
      ? `الإجمالي (مسدد ${inSum.toLocaleString("en")} − مسترد ${outSum.toLocaleString("en")})`
      : "الإجمالي",
    { 6: inSum - outSum },
    MH.length,
  );
  return wb;
}
