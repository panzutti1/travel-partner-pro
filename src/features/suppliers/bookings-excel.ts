// «نزّل كل الحجوزات Excel» on the supplier page (owner 2026-12-07): one row per booking with the stay (check-in / out,
// nights, room types, rooms) and the money — cost, sell, profit, paid with us, paid at the supplier and what the
// customer still owes. The money comes from the supplier page (`supplier_profile_p2`), the stay from the supplier
// statement (`party_statement_detail`); nothing is recomputed on the server's behalf except the per-row arithmetic.
import type { StatementDetail, StatementBooking } from "@/features/statements/api";
import { STAGE_LABEL } from "@/features/hotel-bookings/model";
import type { SupplierProfile } from "./model";

export type SupplierBookingRow = {
  ref: string;
  customer: string;
  guest: string;
  service: string;
  checkIn: string;
  checkOut: string;
  nights: number | null;
  roomTypes: string;
  rooms: number | null;
  meals: string;
  status: string;
  currency: string;
  cost: number | null;
  sell: number;
  profit: number | null;
  paidUs: number;
  paidSupplier: number;
  remaining: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

/** The stay of one booking from its statement lines: dates, nights, room types and how many rooms. */
export function stayOf(b: StatementBooking | undefined) {
  const out = { checkIn: "", checkOut: "", nights: null as number | null, rooms: 0, meals: "" };
  const types = new Map<string, number>();
  for (const l of b?.lines ?? []) {
    if (l.cancelled) continue;
    if (l.kind === "stay") {
      out.checkIn ||= l.check_in;
      out.checkOut = l.check_out || out.checkOut;
      out.nights = (out.nights ?? 0) + num(l.nights);
      out.meals ||= l.meal_plan;
      for (const r of l.rooms) types.set(r.type, (types.get(r.type) ?? 0) + num(r["qty"]));
    } else if (l.kind === "extra") {
      const d = (l.details ?? {}) as Record<string, unknown>;
      out.checkIn ||= str(d["check_in"]) || l.date;
      out.checkOut = str(d["check_out"]) || out.checkOut;
      if (d["nights"] !== undefined) out.nights = (out.nights ?? 0) + num(d["nights"]);
      out.meals ||= str(d["meal_plan"]);
      const lines = Array.isArray(d["room_lines"])
        ? (d["room_lines"] as Record<string, unknown>[])
        : [];
      for (const r of lines)
        types.set(str(r["room"]), (types.get(str(r["room"])) ?? 0) + num(r["qty"]));
    } else {
      out.checkIn ||= l.date;
    }
  }
  for (const v of types.values()) out.rooms += v;
  return {
    ...out,
    roomTypes: Array.from(types.entries())
      .filter(([k]) => k)
      .map(([k, v]) => (v > 1 ? `${k} × ${v}` : k))
      .join("، "),
  };
}

/** One row per booking (its lines with this supplier added up), oldest check-in first. */
export function supplierBookingRows(
  p: Pick<SupplierProfile, "bookings">,
  details: readonly StatementDetail[],
): SupplierBookingRow[] {
  const st = new Map<string, StatementBooking>();
  for (const d of details) for (const b of d.bookings) st.set(b.id, b);
  const by = new Map<string, SupplierBookingRow & { start: string; costKnown: boolean }>();
  for (const b of p.bookings) {
    let row = by.get(b.reservation_id);
    if (!row) {
      const s = stayOf(st.get(b.reservation_id));
      row = {
        ref: b.ref,
        customer: b.customer ?? "",
        guest: b.guest ?? "",
        service: b.title ?? "",
        checkIn: s.checkIn || b.start || "",
        checkOut: s.checkOut || b.end || "",
        nights: s.nights,
        roomTypes: s.roomTypes,
        rooms: s.rooms || null,
        meals: s.meals,
        status: b.cancelled ? "ملغى" : (STAGE_LABEL[b.stage] ?? b.stage),
        currency: b.currency,
        cost: 0,
        sell: 0,
        profit: null,
        paidUs: num(b.paid_us),
        paidSupplier: num(b.collected_at_supplier),
        remaining: 0,
        start: b.start ?? "",
        costKnown: true,
      };
      by.set(b.reservation_id, row);
    }
    row.sell = r2(row.sell + num(b.sell));
    if (b.cost === null) row.costKnown = false;
    else row.cost = r2(num(row.cost) + num(b.cost));
  }
  return Array.from(by.values())
    .map(({ start, costKnown, ...r }) => {
      const cost = costKnown ? r.cost : null;
      return {
        ...r,
        cost,
        profit: cost === null || r.status === "ملغى" ? null : r2(r.sell - cost),
        remaining: r.status === "ملغى" ? 0 : Math.max(0, r2(r.sell - r.paidUs - r.paidSupplier)),
        _start: start,
      };
    })
    .sort(
      (a, b) =>
        (a.checkIn || a._start).localeCompare(b.checkIn || b._start) || a.ref.localeCompare(b.ref),
    )
    .map(({ _start, ...r }) => r);
}

const COLS: {
  h: string;
  w: number;
  k: keyof SupplierBookingRow;
  money?: boolean;
  date?: boolean;
}[] = [
  { h: "رقم الحجز", w: 14, k: "ref" },
  { h: "العميل", w: 24, k: "customer" },
  { h: "النزيل", w: 22, k: "guest" },
  { h: "الفندق / الخدمة", w: 30, k: "service" },
  { h: "تاريخ الدخول", w: 13, k: "checkIn", date: true },
  { h: "تاريخ الخروج", w: 13, k: "checkOut", date: true },
  { h: "عدد الليالي", w: 10, k: "nights" },
  { h: "نوع الغرفة", w: 22, k: "roomTypes" },
  { h: "عدد الغرف", w: 10, k: "rooms" },
  { h: "الإقامة", w: 10, k: "meals" },
  { h: "الحالة", w: 16, k: "status" },
  { h: "العملة", w: 8, k: "currency" },
  { h: "التكلفة", w: 14, k: "cost", money: true },
  { h: "البيع", w: 14, k: "sell", money: true },
  { h: "الربح", w: 13, k: "profit", money: true },
  { h: "دفع عندنا", w: 14, k: "paidUs", money: true },
  { h: "دفع عند المورد", w: 15, k: "paidSupplier", money: true },
  { h: "المتبقي على العميل", w: 16, k: "remaining", money: true },
];

export async function downloadSupplierBookings(
  p: Pick<SupplierProfile, "party" | "bookings">,
  details: readonly StatementDetail[],
  withCost: boolean,
) {
  const rows = supplierBookingRows(p, details);
  const cols = COLS.filter((c) => withCost || (c.k !== "cost" && c.k !== "profit"));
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
  ws.columns = cols.map((c) => ({ width: c.w }));
  const GREEN = "FF0F4C47";
  const line = { style: "thin" as const, color: { argb: "FFD7DED3" } };
  const boxed = { top: line, left: line, bottom: line, right: line };
  ws.mergeCells(1, 1, 1, cols.length);
  const today = new Date().toISOString().slice(0, 10);
  ws.getCell(1, 1).value = `حجوزات المورد — ${p.party.name} (${p.party.code}) — ${today}`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: GREEN } };
  ws.getRow(1).height = 24;
  const head = ws.getRow(3);
  cols.forEach((c, i) => {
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
    cols.forEach((c, j) => {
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
      if (c.k === "profit" && typeof v === "number") cell.font = { color: { argb: "FF16845B" } };
    });
    if (i % 2)
      row.eachCell(
        (cell) =>
          (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6F8F7" } }),
      );
  });
  // totals per currency
  const currencies = Array.from(new Set(rows.map((r) => r.currency)));
  currencies.forEach((cur, i) => {
    const mine = rows.filter((r) => r.currency === cur);
    const row = ws.getRow(4 + rows.length + i);
    cols.forEach((c, j) => {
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
    to: { row: 3 + rows.length, column: cols.length },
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
