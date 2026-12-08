// «نزّل كل الحجوزات Excel» on the «الكل» page (owner 2026-12-08): every booking with him on both sides — «خد مننا»
// (he is the customer: his price) and «خدنا منه» (he is the supplier: our cost) — one row each, totals per side and
// currency. The rows are `allBookings` as the page shows them.
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { BOOK_KIND } from "@/features/customers/model";
import type { AllBooking } from "./all";

export const SIDE_WORD: Record<AllBooking["side"], string> = {
  customer: "خد مننا",
  supplier: "خدنا منه",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function allExcelRows(rows: readonly AllBooking[]) {
  return [...rows]
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.ref.localeCompare(b.ref))
    .map((r) => ({
      side: SIDE_WORD[r.side],
      ref: r.ref,
      service: r.title ?? "",
      kind: BOOK_KIND[r.kind] ?? r.kind,
      who: r.who ?? "",
      start: r.start ?? "",
      end: r.end ?? "",
      status: r.cancelled ? "ملغى" : (STAGE_LABEL[r.stage] ?? r.stage),
      currency: r.currency,
      amount: r2(r.amount),
      paid: r2(r.paid),
      left: r2(r.left),
    }));
}

type Row = ReturnType<typeof allExcelRows>[number];
const COLS: { h: string; w: number; k: keyof Row; money?: boolean }[] = [
  { h: "الحالة معاه", w: 12, k: "side" },
  { h: "رقم الحجز", w: 14, k: "ref" },
  { h: "الخدمة / البرنامج", w: 30, k: "service" },
  { h: "النوع", w: 12, k: "kind" },
  { h: "لمين", w: 22, k: "who" },
  { h: "من", w: 13, k: "start" },
  { h: "إلى", w: 13, k: "end" },
  { h: "حالة الحجز", w: 16, k: "status" },
  { h: "العملة", w: 8, k: "currency" },
  { h: "المبلغ", w: 14, k: "amount", money: true },
  { h: "المدفوع", w: 14, k: "paid", money: true },
  { h: "الباقي", w: 14, k: "left", money: true },
];

export async function downloadAllBookings(
  party: { name: string; code: string },
  all: readonly AllBooking[],
) {
  const rows = allExcelRows(all);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Valley X";
  wb.created = new Date();
  const ws = wb.addWorksheet("الحجوزات", {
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
  ws.mergeCells(1, 1, 1, COLS.length);
  const today = new Date().toISOString().slice(0, 10);
  ws.getCell(1, 1).value = `كل الحجوزات معاه — ${party.name} (${party.code}) — ${today}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: GREEN } };
  ws.getRow(1).height = 24;
  const head = ws.getRow(3);
  COLS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.h;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = boxed;
  });
  head.height = 30;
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
      if (c.money && typeof v === "number") cell.numFmt = "#,##0.00";
      if (c.k === "left" && typeof v === "number" && v > 0)
        cell.font = { bold: true, color: { argb: "FFC44D4D" } };
      if (c.k === "side")
        cell.font = { bold: true, color: { argb: r.side === "خد مننا" ? "FFD9601A" : "FF6D4BD8" } };
    });
    if (i % 2)
      row.eachCell(
        (cell) =>
          (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F8F7" } }),
      );
  });
  // totals per side and currency
  const groups = Array.from(new Set(rows.map((r) => `${r.side}|${r.currency}`)));
  groups.forEach((g, i) => {
    const [side, cur] = g.split("|") as [string, string];
    const mine = rows.filter((r) => r.side === side && r.currency === cur);
    const row = ws.getRow(4 + rows.length + i);
    COLS.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      if (j === 0) cell.value = side;
      else if (j === 1) cell.value = `الإجمالي (${mine.length} حجز)`;
      else if (c.k === "currency") cell.value = cur;
      else if (c.money) cell.value = r2(mine.reduce((s, r) => s + Number(r[c.k]), 0));
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6F6F3" } };
      cell.border = boxed;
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
  a.download = `${party.name} - كل الحجوزات - ${today}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
