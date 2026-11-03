// «كشف الوصول» as Excel for the hotel / company: one sheet per hotel or company, right-to-left,
// company letterhead line, one row per room / service, what the guest pays at the hotel. exceljs is
// loaded only when the file is made.
import type { Company } from "@/features/company/api";
import { SUPPLIER_HEAD, supplierLines, type ProviderGroup } from "./model";

export async function manifestXlsx(
  groups: readonly ProviderGroup[],
  company: Company,
  from: string,
  to: string,
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const brand = (company.brand_color || "#1F4A33").replace("#", "");
  const used = new Set<string>();
  for (const g of groups) {
    // sheet names: ≤ 31 chars, unique, no []:*?/\
    let name =
      g.provider
        .replace(/[[\]:*?/\\]/g, " ")
        .slice(0, 28)
        .trim() || "كشف";
    for (let i = 2; used.has(name); i++) name = `${name.slice(0, 26)} ${i}`;
    used.add(name);
    const ws = wb.addWorksheet(name, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 4 }],
    });
    ws.mergeCells(1, 1, 1, SUPPLIER_HEAD.length);
    ws.getCell(1, 1).value = `${company.name} — كشف وصول ${g.provider}`;
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
    ws.mergeCells(2, 1, 2, SUPPLIER_HEAD.length);
    ws.getCell(2, 1).value =
      `من ${from}${to !== from ? ` إلى ${to}` : ""} · ${g.rows.length} حجز · ${g.rooms} ${g.type === "hotel" || g.type === "hotel_external" ? "غرفة" : "فرد"}` +
      (company.phone ? ` · للتواصل ${company.whatsapp || company.phone}` : "");
    ws.getCell(2, 1).font = { size: 10, color: { argb: "FF5E6B65" } };
    const head = ws.getRow(4);
    SUPPLIER_HEAD.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    head.height = 22;
    let n = 5;
    for (const r of g.rows) {
      for (const line of supplierLines(r)) {
        const row = ws.getRow(n++);
        line.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.alignment = { vertical: "top", wrapText: true };
          c.border = { bottom: { style: "hair", color: { argb: "FFCCD3D0" } } };
        });
        if (line[10]) row.getCell(11).font = { bold: true, color: { argb: "FFA8661B" } };
      }
    }
    const widths = [12, 12, 13, 14, 16, 30, 15, 16, 34, 24, 14];
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const totals = Object.entries(g.atHotel);
    if (totals.length) {
      const row = ws.getRow(n + 1);
      row.getCell(10).value = "إجمالي يدفع عندكم";
      row.getCell(11).value = totals.map(([c, v]) => `${v} ${c}`).join(" + ");
      row.font = { bold: true };
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
