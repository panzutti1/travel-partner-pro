// Rate sheet ↔ Excel. Export = the sheet as typed (same columns the import reads back); import = any sheet with
// From / To columns (header guessed, Arabic or English), read through the rooming list's `readTable` (exceljs, lazy).
import { readTable } from "@/features/hotel-bookings/rooming-excel";
import { download } from "@/features/crm/excel";
import { EXPORT_HEAD, exportRow, importRows, type Period } from "./model";

export async function exportSheet(hotel: string, rows: readonly Period[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Rates", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(EXPORT_HEAD);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  [...rows].sort((a, b) => a.from.localeCompare(b.from)).forEach((p) => ws.addRow(exportRow(p)));
  ws.columns.forEach((c, i) => (c.width = i < 2 ? 13 : i > 10 ? 36 : 12));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: EXPORT_HEAD.length } };
  const buf = await wb.xlsx.writeBuffer();
  const safe = hotel.replace(/[^\p{L}\p{N} _-]+/gu, " ").trim() || "hotel";
  download(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${safe} - Corporate Rates.xlsx`,
  );
}

export async function importSheet(file: File, today: string) {
  const { ours, table } = await readTable(file, 1000);
  if (ours) throw new Error("ده شيت تسكين مش شيت أسعار");
  return importRows(table, today);
}
