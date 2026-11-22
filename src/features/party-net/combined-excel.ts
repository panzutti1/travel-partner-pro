// The combined customer + supplier Excel (owner 2026-11-22): «الصافي» first, then the customer workbook's sheets
// («عميل - …») and the supplier workbook's sheets («مورد - …»), each built by the usual statement code.
import type { Workbook } from "exceljs";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "@/features/statements/api";
import { buildStatementWorkbook } from "@/features/statements/excel";
import type { NetCurrency } from "./api";
import { netLines, netSide, shownNet } from "./model";

/** a sheet name Excel accepts: ≤ 31 characters, none of : \ / ? * [ ] */
export const sheetName = (prefix: string, name: string) =>
  `${prefix} - ${name}`.replace(/[:\\/?*[\]]/g, " ").slice(0, 31);

/** copy every sheet of `from` into `to` under a prefixed name (cells, styles, merges, widths, views) */
export function copySheets(to: Workbook, from: Workbook, prefix: string) {
  for (const ws of from.worksheets) {
    const n = to.addWorksheet(sheetName(prefix, ws.name));
    n.model = { ...ws.model, id: n.id, name: n.name } as typeof n.model;
  }
}

export async function buildCombinedWorkbook(
  cust: StatementDetail,
  custLedger: StatementRow[],
  sup: StatementDetail,
  supLedger: StatementRow[],
  c: NetCurrency,
  name: string,
  company = "",
): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company || "Valley X";
  wb.created = new Date();
  const ws = wb.addWorksheet("الصافي", { views: [{ rightToLeft: true }] });
  ws.columns = [{ width: 46 }, { width: 22 }];
  ws.mergeCells(1, 1, 1, 2);
  ws.getCell(1, 1).value = `${name} — كشف حساب موحد (عميل ومورد) — ${c.currency}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  let r = 3;
  for (const l of netLines(c)) {
    ws.getCell(r, 1).value = l.paper;
    ws.getCell(r, 2).value = l.sign * l.amount;
    ws.getCell(r, 2).numFmt = "#,##0.00;[Red]-#,##0.00";
    r += 1;
  }
  r += 1;
  const side = netSide(c);
  ws.getCell(r, 1).value =
    side === "him"
      ? "الرصيد الصافي المستحق عليكم"
      : side === "us"
        ? "الرصيد الصافي المستحق لكم"
        : "الحساب مسدد بالكامل";
  ws.getCell(r, 2).value = Math.abs(shownNet(c));
  ws.getCell(r, 2).numFmt = "#,##0.00";
  ws.getRow(r).font = { bold: true };
  if (c.our_insurance > 0.005) {
    ws.getCell(r + 2, 1).value = "مبلغ التأمين المودع لديكم (لا يدخل في الصافي)";
    ws.getCell(r + 2, 2).value = c.our_insurance;
  }
  copySheets(wb, await buildStatementWorkbook(cust, custLedger, company), "عميل");
  copySheets(wb, await buildStatementWorkbook(sup, supLedger, company), "مورد");
  return wb;
}
