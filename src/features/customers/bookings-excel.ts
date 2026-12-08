// «نزّل كل الحجوزات Excel» on the customer page (owner 2026-12-08, the supplier page's twin): one row per booking —
// the service, who receives it, the dates and nights, the stage, the price, what he paid and what he still owes.
// The numbers are the customer page's own (`customer_profile`); only the per-booking sums are added up here.
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import { BOOK_KIND, type CustomerProfile } from "./model";

export type CustomerBookingRow = {
  ref: string;
  service: string;
  kind: string;
  guest: string;
  start: string;
  end: string;
  nights: number | null;
  status: string;
  currency: string;
  price: number;
  paid: number;
  remaining: number;
  dueDate: string;
  by: string;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

function nightsBetween(a: string, b: string): number | null {
  if (!a || !b || b <= a) return null;
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** One row per booking (its services added up), earliest start first. */
export function customerBookingRows(p: Pick<CustomerProfile, "bookings">): CustomerBookingRow[] {
  const by = new Map<string, CustomerBookingRow>();
  for (const b of p.bookings) {
    let row = by.get(b.reservation_id);
    if (!row) {
      row = {
        ref: b.ref,
        service: b.title ?? "",
        kind: BOOK_KIND[b.kind] ?? b.kind,
        guest: b.guest ?? "",
        start: b.start ?? "",
        end: b.end ?? "",
        nights: null,
        status: b.cancelled ? "ملغى" : (STAGE_LABEL[b.stage] ?? b.stage),
        currency: b.currency,
        price: 0,
        paid: 0,
        remaining: 0,
        dueDate: b.due_date ?? "",
        by: b.by ?? "",
      };
      by.set(b.reservation_id, row);
    }
    row.price = r2(row.price + num(b.due));
    row.paid = r2(row.paid + num(b.paid));
    row.remaining = r2(row.remaining + num(b.owes));
    if (b.start && (!row.start || b.start < row.start)) row.start = b.start;
    if (b.end && b.end > row.end) row.end = b.end;
  }
  return Array.from(by.values())
    .map((r) => ({ ...r, nights: nightsBetween(r.start, r.end) }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.ref.localeCompare(b.ref));
}

const COLS: { h: string; w: number; k: keyof CustomerBookingRow; money?: boolean }[] = [
  { h: "رقم الحجز", w: 14, k: "ref" },
  { h: "الخدمة / البرنامج", w: 30, k: "service" },
  { h: "النوع", w: 12, k: "kind" },
  { h: "مستلم الخدمة", w: 22, k: "guest" },
  { h: "من", w: 13, k: "start" },
  { h: "إلى", w: 13, k: "end" },
  { h: "عدد الليالي", w: 10, k: "nights" },
  { h: "الحالة", w: 16, k: "status" },
  { h: "العملة", w: 8, k: "currency" },
  { h: "السعر", w: 14, k: "price", money: true },
  { h: "المدفوع", w: 14, k: "paid", money: true },
  { h: "المتبقي على العميل", w: 16, k: "remaining", money: true },
  { h: "ميعاد السداد", w: 13, k: "dueDate" },
  { h: "سجّله", w: 16, k: "by" },
];

export async function downloadCustomerBookings(p: Pick<CustomerProfile, "party" | "bookings">) {
  const rows = customerBookingRows(p);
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
  ws.getCell(1, 1).value = `حجوزات العميل — ${p.party.name} (${p.party.code}) — ${today}`;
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
      cell.value = v === null || v === "" ? "—" : v;
      cell.border = boxed;
      cell.alignment = {
        vertical: "middle",
        horizontal: c.money ? "right" : "center",
        wrapText: true,
      };
      if (c.money && typeof v === "number") cell.numFmt = "#,##0.00";
      if (c.k === "remaining" && typeof v === "number" && v > 0)
        cell.font = { bold: true, color: { argb: "FFC44D4D" } };
      if (c.k === "paid" && typeof v === "number" && v > 0)
        cell.font = { color: { argb: "FF16845B" } };
    });
    if (i % 2)
      row.eachCell(
        (cell) =>
          (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F8F7" } }),
      );
  });
  const currencies = Array.from(new Set(rows.map((r) => r.currency)));
  currencies.forEach((cur, i) => {
    const mine = rows.filter((r) => r.currency === cur);
    const row = ws.getRow(4 + rows.length + i);
    COLS.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      if (j === 0) cell.value = `الإجمالي (${mine.length} حجز)`;
      else if (c.k === "currency") cell.value = cur;
      else if (c.money) cell.value = r2(mine.reduce((s, r) => s + num(r[c.k]), 0));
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
  a.download = `${p.party.name} - حجوزات - ${today}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
