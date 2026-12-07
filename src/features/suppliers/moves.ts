// «كشف الحساب والحركات المالية» on the supplier page (owner 2026-12-07: «حركات مالية بس، التحويلات والمقاصات … زي
// تيبل الحجوزات، 7 رو وبعدها الصفحة التانية، وExcel فيه كل التحويلات بكل تفاصيلها»): the money moves of the supplier
// statement (`party_statement_detail.moves`) as rows. Planned collections (not money yet) are left out.
import type { StatementDetail, StatementMove } from "@/features/statements/api";
import { CHECK_LABEL, moveLabel } from "@/features/statements/model";
import { payText } from "@/features/statements/paper";

export type MoveRow = {
  date: string;
  ref: string;
  type: string;
  direction: string;
  amount: number;
  currency: string;
  how: string;
  account: string;
  transferRef: string;
  bookings: string;
  notes: string;
  state: string;
  by: string;
};

export function moveRows(d: Pick<StatementDetail, "moves" | "side" | "currency">): MoveRow[] {
  return (d.moves ?? [])
    .filter((m: StatementMove) => m.status !== "planned" && !m.planned)
    .map((m) => ({
      date: m.date,
      ref: m.ref,
      type: moveLabel(m, d.side),
      direction:
        d.side === "supplier"
          ? m.direction === "out"
            ? "دفعناله"
            : "رجعلنا منه"
          : m.direction === "in"
            ? "دفعلنا"
            : "رجعناله",
      amount: Number(m.amount) || 0,
      currency: d.currency,
      how: payText(m, d.side),
      // our internal netting accounts are not a place money went
      account:
        m.account && !m.account.startsWith("NET-") && !m.account.includes("المقاصة الداخلي")
          ? m.account
          : "",
      transferRef: m.transfer_ref ?? "",
      bookings: (m.bookings ?? []).map((b) => b.ref).join("، "),
      notes: m.notes ?? "",
      state:
        m.status === "cancelled"
          ? "ملغي"
          : m.check
            ? (CHECK_LABEL[m.check] ?? m.check)
            : m.kind === "reversal"
              ? "قيد عكسي"
              : "مسجّل",
      by: m.by ?? "",
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.ref.localeCompare(a.ref));
}

const COLS: { h: string; w: number; k: keyof MoveRow; money?: boolean }[] = [
  { h: "التاريخ", w: 12, k: "date" },
  { h: "رقم السند", w: 14, k: "ref" },
  { h: "النوع", w: 20, k: "type" },
  { h: "الحركة", w: 12, k: "direction" },
  { h: "المبلغ", w: 14, k: "amount", money: true },
  { h: "العملة", w: 8, k: "currency" },
  { h: "طريقة الدفع", w: 34, k: "how" },
  { h: "الحساب", w: 20, k: "account" },
  { h: "رقم التحويل", w: 16, k: "transferRef" },
  { h: "الحجوزات", w: 26, k: "bookings" },
  { h: "ملاحظات", w: 40, k: "notes" },
  { h: "الحالة", w: 16, k: "state" },
  { h: "سجّلها", w: 16, k: "by" },
];

export async function downloadMoves(name: string, code: string, rows: readonly MoveRow[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Valley X";
  wb.created = new Date();
  const ws = wb.addWorksheet("الحركات المالية", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  ws.columns = COLS.map((c) => ({ width: c.w }));
  const GREEN = "FF0F4C47";
  const line = { style: "thin" as const, color: { argb: "FFD7DED3" } };
  const boxed = { top: line, left: line, bottom: line, right: line };
  const today = new Date().toISOString().slice(0, 10);
  ws.mergeCells(1, 1, 1, COLS.length);
  ws.getCell(1, 1).value = `الحركات المالية — ${name} (${code}) — ${today}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: GREEN } };
  const head = ws.getRow(3);
  COLS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.h;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = boxed;
  });
  rows.forEach((r, i) => {
    const row = ws.getRow(4 + i);
    COLS.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      const v = r[c.k];
      cell.value = v === "" ? "—" : v;
      cell.border = boxed;
      cell.alignment = {
        vertical: "middle",
        horizontal: c.money ? "right" : "center",
        wrapText: true,
      };
      if (c.money) cell.numFmt = "#,##0.00";
    });
  });
  ws.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: 3 + rows.length, column: COLS.length },
  };
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name} - الحركات المالية - ${today}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
