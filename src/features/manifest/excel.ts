// «كشف الوصول» as Excel for the hotel / company: one sheet per hotel or company, right-to-left,
// company letterhead line, one row per room / service, what the guest pays at the hotel. exceljs is
// loaded only when the file is made.
import type { Company } from "@/features/company/api";
import { HOTEL_HEAD, INTERNAL_HEAD, cashOnArrival, hotelLines, internalLines, type ManifestRow, type ProviderGroup } from "./model";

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
    ws.mergeCells(1, 1, 1, HOTEL_HEAD.length);
    ws.getCell(1, 1).value = `${company.name} — كشف وصول ${g.provider}`;
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
    ws.mergeCells(2, 1, 2, HOTEL_HEAD.length);
    ws.getCell(2, 1).value =
      `من ${from}${to !== from ? ` إلى ${to}` : ""} · ${g.rows.length} حجز · ${g.rooms} ${g.type === "hotel" || g.type === "hotel_external" ? "غرفة" : "فرد"}` +
      (company.phone ? ` · للتواصل ${company.whatsapp || company.phone}` : "");
    ws.getCell(2, 1).font = { size: 10, color: { argb: "FF5E6B65" } };
    const head = ws.getRow(4);
    HOTEL_HEAD.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    head.height = 22;
    let n = 5;
    for (const r of g.rows) {
      for (const line of hotelLines(r)) {
        const row = ws.getRow(n++);
        line.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.alignment = { vertical: "top", wrapText: true };
          c.border = { bottom: { style: "hair", color: { argb: "FFCCD3D0" } } };
        });
        if (line[5]) row.getCell(6).font = { bold: true, color: { argb: "FFA8661B" } };
      }
    }
    const widths = [13, 13, 24, 11, 36, 16];
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const totals = Object.entries(g.atHotel);
    if (totals.length) {
      const row = ws.getRow(n + 1);
      row.getCell(5).value = "إجمالي يدفع عندكم";
      row.getCell(6).value = totals.map(([c, v]) => `${v} ${c}`).join(" + ");
      row.font = { bold: true };
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** The full sheet for us: everything about each booking, what is paid at the hotel and the cash due on arrival. */
export async function internalXlsx(rows: readonly ManifestRow[], company: Company, from: string, to: string, today: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const brand = (company.brand_color || "#1F4A33").replace("#", "");
  const ws = wb.addWorksheet("كشف داخلي", { views: [{ rightToLeft: true, state: "frozen", ySplit: 3, xSplit: 2 }] });
  const cols = INTERNAL_HEAD.length;
  ws.mergeCells(1, 1, 1, cols);
  ws.getCell(1, 1).value = `${company.name} — كشف الوصول الداخلي · من ${from}${to !== from ? ` إلى ${to}` : ""} · ${rows.length} حجز`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
  const head = ws.getRow(3);
  INTERNAL_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  head.height = 24;
  let n = 4;
  const hotel: Record<string, number> = {};
  const cash: Record<string, number> = {};
  for (const r of rows) {
    internalLines(r, today).forEach((line) => {
      const row = ws.getRow(n++);
      line.forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.alignment = { vertical: "top", wrapText: true };
        c.border = { bottom: { style: "hair", color: { argb: "FFCCD3D0" } } };
        if (typeof v === "number" && i >= 16) c.numFmt = "#,##0.##";
      });
      if (line[20] !== "") row.getCell(21).font = { bold: true, color: { argb: "FFA8661B" } };
    });
    if (r.at_hotel > 0) hotel[r.currency] = (hotel[r.currency] ?? 0) + r.at_hotel;
    const c = cashOnArrival(r);
    if (c > 0) cash[r.currency] = (cash[r.currency] ?? 0) + c;
  }
  [26, 13, 14, 18, 22, 15, 12, 12, 8, 14, 20, 9, 34, 16, 28, 8, 13, 13, 13, 14, 14, 16, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const sum = (m: Record<string, number>) => Object.entries(m).map(([c, v]) => `${v.toLocaleString("en-US")} ${c}`).join(" + ") || "—";
  const t1 = ws.getRow(n + 1);
  t1.getCell(19).value = "إجمالي يدفع في الفنادق";
  t1.getCell(20).value = sum(hotel);
  const t2 = ws.getRow(n + 2);
  t2.getCell(19).value = "إجمالي كاش الخزنة عند الوصول";
  t2.getCell(20).value = sum(cash);
  t1.font = { bold: true };
  t2.font = { bold: true, color: { argb: "FFA8661B" } };
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
