// «كشف الوصول» as Excel for the hotel / company: one sheet per hotel or company, right-to-left,
// company letterhead line, one row per room / service, what the guest pays at the hotel. exceljs is
// loaded only when the file is made.
import type { Company } from "@/features/company/api";
import {
  HOTEL_HEAD,
  INTERNAL_HEAD,
  atHotelLeft,
  leftAll,
  byProvider,
  supplierSheet,
  tabOf,
  internalLines,
  type ManifestRow,
  type ProviderGroup,
} from "./model";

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
    // the kind of the group decides its columns (owner 2026-11-25)
    // the guests' names, or our company's — never our customer's (owner 2026-12-03)
    const sheet = supplierSheet(g.rows[0] ? tabOf(g.rows[0]) : "hotel", {
      name: company.name,
      phone: company.whatsapp || company.phone || "",
    });
    const isHotel = sheet.head === HOTEL_HEAD;
    ws.mergeCells(1, 1, 1, sheet.head.length);
    ws.getCell(1, 1).value = `${company.name} — كشف وصول ${g.provider}`;
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
    ws.mergeCells(2, 1, 2, sheet.head.length);
    ws.getCell(2, 1).value =
      `من ${from}${to !== from ? ` إلى ${to}` : ""} · ${g.rows.length} حجز · ${g.rooms} ${g.type === "hotel" || g.type === "hotel_external" ? "غرفة" : "فرد"}` +
      (company.phone ? ` · للتواصل ${company.whatsapp || company.phone}` : "");
    ws.getCell(2, 1).font = { size: 10, color: { argb: "FF5E6B65" } };
    const head = ws.getRow(4);
    sheet.head.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    head.height = 22;
    let n = 5;
    for (const r of g.rows) {
      for (const line of sheet.lines(r)) {
        const row = ws.getRow(n++);
        line.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.alignment = { vertical: "top", wrapText: true };
          c.border = { bottom: { style: "hair", color: { argb: "FFCCD3D0" } } };
        });
        if (isHotel && line[8]) row.getCell(9).font = { bold: true, color: { argb: "FFA8661B" } };
      }
    }
    const widths = isHotel
      ? [34, 13, 13, 10, 10, 24, 10, 16, 18, 32]
      : sheet.head.map((_, i) => (i === 0 ? 30 : 18));
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const left: Record<string, number> = {};
    for (const r of g.rows) {
      const v = atHotelLeft(r);
      if (v > 0) left[r.currency] = (left[r.currency] ?? 0) + v;
    }
    const totals = Object.entries(left);
    if (totals.length) {
      const row = ws.getRow(n + 1);
      row.getCell(6).value = "إجمالي التحصيل عند الوصول";
      row.getCell(7).value = totals
        .map(([c, v]) => `${v.toLocaleString("en-US")} ${c}`)
        .join(" + ");
      row.font = { bold: true };
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** The sheet for us: one sheet per hotel / company, one row per booking — guest, customer kind and name,
 *  stay, rooms, paid / unpaid and how the rest is collected. */
export async function internalXlsx(
  rows: readonly ManifestRow[],
  company: Company,
  from: string,
  to: string,
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const brand = (company.brand_color || "#1F4A33").replace("#", "");
  const cols = INTERNAL_HEAD.length;
  const used = new Set<string>();
  const sum = (m: Record<string, number>) =>
    Object.entries(m)
      .map(([c, v]) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${c}`)
      .join(" + ") || "—";
  for (const g of byProvider(rows)) {
    let name =
      g.provider
        .replace(/[[\]:*?/\\]/g, " ")
        .slice(0, 28)
        .trim() || "كشف";
    for (let i = 2; used.has(name); i++) name = `${name.slice(0, 26)} ${i}`;
    used.add(name);
    const ws = wb.addWorksheet(name, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }],
    });
    ws.mergeCells(1, 1, 1, cols);
    ws.getCell(1, 1).value =
      `${company.name} — كشف داخلي ${g.provider} · من ${from}${to !== from ? ` إلى ${to}` : ""} · ${g.rows.length} حجز`;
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
    const paid: Record<string, number> = {};
    const owed: Record<string, number> = {};
    for (const r of g.rows) {
      for (const line of internalLines(r)) {
        const row = ws.getRow(n++);
        line.forEach((v, i) => {
          const c = row.getCell(i + 1);
          c.value = v;
          c.alignment = { vertical: "top", wrapText: true };
          c.border = { bottom: { style: "hair", color: { argb: "FFCCD3D0" } } };
        });
        if (leftAll(r) > 0) row.getCell(12).font = { bold: true, color: { argb: "FFB42318" } };
      }
      paid[r.currency] = (paid[r.currency] ?? 0) + r.paid;
      if (leftAll(r) > 0) owed[r.currency] = (owed[r.currency] ?? 0) + leftAll(r);
    }
    [30, 10, 26, 13, 13, 10, 10, 22, 10, 16, 16, 16, 30, 30].forEach(
      (w, i) => (ws.getColumn(i + 1).width = w),
    );
    const t = ws.getRow(n + 1);
    t.getCell(10).value = "الإجمالي";
    t.getCell(11).value = sum(paid);
    t.getCell(12).value = sum(owed);
    t.font = { bold: true };
  }
  if (!wb.worksheets.length) wb.addWorksheet("كشف داخلي");
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
