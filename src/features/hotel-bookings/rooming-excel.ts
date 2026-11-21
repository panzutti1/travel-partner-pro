// Excel files for the rooming list. exceljs is loaded only when a sheet is made or read.
import type { Workbook, Worksheet, CellValue } from "exceljs";
import { MEAL_PLANS, dateAr } from "@/features/operations/model";
import type { BookingDetail } from "./api";
import {
  agesText,
  groupKey,
  periodLabel,
  sheetRooms,
  readSheetDate,
  typeLabel,
  type DraftPeriod,
  type ParsedRow,
} from "./rooming";

const MARK = "valleyx-rooming-v1";
const MARK_GROUP = "valleyx-rooming-group-v1";
const HEAD_ROW = 9;
/** Blank rows under the rooms for extra rooms the customer wants to add. */
const EXTRA_ROWS = 20;
const GREEN = "FF1F4A33";
const LIME = "FFF1F9D2";
const LINE = "FFD7DED3";

const COLS = [
  { key: "n", header: "#", width: 6 },
  { key: "type", header: "نوع الغرفة", width: 22 },
  { key: "no", header: "رقم الغرفة", width: 11 },
  { key: "name", header: "اسم المستلم", width: 34 },
  { key: "phone", header: "التليفون", width: 18 },
  { key: "kids", header: "عدد الأطفال", width: 11 },
  { key: "ages", header: "سن الأطفال", width: 16 },
  { key: "notes", header: "ملاحظات", width: 34 },
  { key: "key", header: "key", width: 4 },
] as const;

async function newBook(): Promise<Workbook> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Valley X";
  wb.created = new Date();
  return wb;
}

const meal = (m: string) => MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;

/** Visible columns (the hidden room key comes after them). */
const SHOWN = 8;

function info(ws: Worksheet, b: BookingDetail, title: string, lines: [string, string][]) {
  ws.mergeCells(1, 1, 1, SHOWN);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 16, color: { argb: GREEN } };
  ws.getRow(1).height = 28;
  lines.forEach(([k, v], i) => {
    const r = 2 + i;
    ws.getCell(r, 1).value = k;
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).font = { bold: true, color: { argb: "FF56655A" } };
    ws.getCell(r, 3).value = v;
    ws.mergeCells(r, 3, r, SHOWN);
    ws.getCell(r, 3).alignment = {
      horizontal: "right",
      vertical: "middle",
      wrapText: true,
      readingOrder: "rtl",
    };
    if (!k) ws.getRow(r).height = 30;
  });
}

function header(ws: Worksheet, labels: string[]) {
  const row = ws.getRow(HEAD_ROW);
  labels.forEach((h, i) => {
    const c = row.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    c.alignment = { vertical: "middle", horizontal: "center" };
  });
  row.height = 22;
}

const border = { style: "thin" as const, color: { argb: LINE } };
const boxed = { top: border, left: border, bottom: border, right: border };

async function download(wb: Workbook, file: string) {
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const safe = (s: string) => s.replace(/[^\w.-]+/g, "-");

/** The sheet the customer fills: one locked row per room, coloured cells to type in, extra rows. */
export async function buildCustomerSheet(b: BookingDetail): Promise<Workbook> {
  const wb = await newBook();
  const ws = wb.addWorksheet("Rooming List", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: HEAD_ROW }],
    properties: { defaultRowHeight: 20 },
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  ws.columns = COLS.map((c) => ({ key: c.key, width: c.width }));
  info(ws, b, `شيت المستلمين — ${b.hotel.name}`, [
    ["رقم الحجز", b.ref],
    ["العميل", b.customer.name],
    ["الوصول ← المغادرة", `${dateAr(b.check_in)} ← ${dateAr(b.check_out)} (${b.nights} ليالي)`],
    ["الوجبات", meal(b.meal_plan)],
    ["الغرف", b.rooms.map((r) => `${r.qty} ${typeLabel(r)}`).join(" + ")],
    [
      "",
      "اكتب في الخانات الملونة بس: اسم المستلم، تليفونه، عدد الأطفال في الغرفة وسن كل طفل (مثلًا: 5، 8)، وأي ملاحظات. الأطفال بيتحسبوا بسنهم حسب سياسة الفندق.",
    ],
    [
      "",
      "لو محتاج غرف زيادة: استخدم الصفوف الفاضية تحت واختار نوع الغرفة. الغرف الزيادة بنفس سعر الحجز.",
    ],
  ]);
  ws.getRow(7).getCell(3).font = { color: { argb: "FF3C7A4E" } };
  ws.getRow(8).getCell(3).font = { color: { argb: "FF3C7A4E" } };
  header(
    ws,
    COLS.map((c) => c.header),
  );

  const rooms = sheetRooms(b.rooms);
  const types = b.rooms.map(typeLabel);
  const total = rooms.length + EXTRA_ROWS;
  for (let i = 0; i < total; i++) {
    const r = rooms[i];
    const row = ws.getRow(HEAD_ROW + 1 + i);
    row.values = r
      ? [i + 1, r.type, r.number, r.name, r.phone, r.kids.length, agesText(r.kids), r.notes, r.key]
      : [i + 1, "", "زيادة", "", "", "", "", "", ""];
    for (let c = 1; c <= SHOWN; c++) {
      const cell = row.getCell(c);
      cell.border = boxed;
      cell.alignment = {
        vertical: "middle",
        horizontal: c <= 3 || c === 6 || c === 7 ? "center" : "right",
      };
      const editable = c >= 4 || (!r && c === 2);
      if (editable) {
        cell.protection = { locked: false };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIME } };
      }
      if (c === 5 || c === 7) cell.numFmt = "@";
    }
    row.getCell(6).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [0, 9],
      showErrorMessage: true,
      errorTitle: "عدد الأطفال",
      error: "اكتب رقم من 0 لحد 9",
    };
    if (!r) {
      row.getCell(2).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`"${types.join(",").replace(/"/g, "")}"`],
        showErrorMessage: true,
        errorTitle: "نوع الغرفة",
        error: "اختار نوع غرفة من الحجز",
      };
      row.getCell(3).font = { color: { argb: "FF7A887D" } };
    }
  }
  ws.getColumn(SHOWN + 1).hidden = true;
  // the room key stays readable for the import but never shows or spills into the next column
  ws.getColumn(SHOWN + 1).eachCell((c) => {
    c.numFmt = ";;;";
  });

  const meta = wb.addWorksheet("vx", { state: "veryHidden" });
  meta.getCell("A1").value = MARK;
  meta.getCell("A2").value = b.reservation_id;
  meta.getCell("A3").value = b.ref;

  await ws.protect("", {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatColumns: true,
    formatRows: true,
  });
  return wb;
}

export async function downloadCustomerSheet(b: BookingDetail, file?: string) {
  await download(await buildCustomerSheet(b), file ?? `Rooming-List-${safe(b.ref)}.xlsx`);
}

/** The list for the hotel: booking facts and every room with its receiver. */
export async function buildHotelSheet(b: BookingDetail): Promise<Workbook> {
  const wb = await newBook();
  const ws = wb.addWorksheet("Rooming List", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: HEAD_ROW }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  ws.columns = [6, 22, 11, 34, 18, 11, 16, 34].map((width) => ({ width }));
  info(ws, b, `Rooming List — ${b.hotel.name}`, [
    ["رقم الحجز / Booking", b.ref],
    ["الوصول / Check-in", b.check_in],
    ["المغادرة / Check-out", `${b.check_out} (${b.nights} nights)`],
    ["الوجبات / Board", meal(b.meal_plan)],
    ["رقم تأكيد الفندق", b.hotel_confirmation_no || "—"],
    ["الغرف / Rooms", b.rooms.map((r) => `${r.qty} ${typeLabel(r)}`).join(" + ")],
  ]);
  header(ws, [
    "#",
    "نوع الغرفة / Room",
    "رقم",
    "اسم المستلم / Guest",
    "التليفون / Phone",
    "أطفال / Children",
    "سن الأطفال / Ages",
    "ملاحظات / Notes",
  ]);
  sheetRooms(b.rooms).forEach((r, i) => {
    const row = ws.getRow(HEAD_ROW + 1 + i);
    row.values = [
      i + 1,
      r.type,
      r.number,
      r.name || "—",
      r.phone,
      r.kids.length || "",
      agesText(r.kids),
      r.notes,
    ];
    for (let c = 1; c <= SHOWN; c++) {
      row.getCell(c).border = boxed;
      row.getCell(c).alignment = { vertical: "middle", horizontal: c <= 3 ? "center" : "right" };
    }
  });
  return wb;
}

export async function downloadHotelSheet(b: BookingDetail) {
  await download(await buildHotelSheet(b), `Rooming-List-${safe(b.ref)}-hotel.xlsx`);
}

function text(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return text((v as { result?: CellValue }).result ?? null);
  }
  return "";
}

export type ReadSheet = {
  reservationId: string | null;
  ref: string | null;
  /** a whole-booking sheet: the periods it was made for */
  group: string[] | null;
  /** a whole-booking sheet made before booking: each period's hotel and dates */
  periods: DraftPeriod[] | null;
  rows: ParsedRow[];
};

/** Read the filled sheet; columns are found by their header so a re-arranged file still works. */
export async function readRoomingSheet(data: ArrayBuffer): Promise<ReadSheet> {
  const wb = await newBook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new Error("الملف مش Excel (.xlsx) أو بايظ");
  }
  const meta = wb.getWorksheet("vx");
  const mark = meta ? text(meta.getCell("A1").value) : "";
  const reservationId = mark === MARK ? text(meta!.getCell("A2").value) || null : null;
  const group =
    mark === MARK_GROUP ? text(meta!.getCell("A2").value).split(",").filter(Boolean) : null;
  const ref = mark === MARK ? text(meta!.getCell("A3").value) || null : null;
  let periods: DraftPeriod[] | null = null;
  if (mark === MARK_GROUP && text(meta!.getCell("A4").value)) {
    try {
      periods = JSON.parse(text(meta!.getCell("A4").value)) as DraftPeriod[];
    } catch {
      periods = null;
    }
  }

  const sheets = wb.worksheets.filter((w) => w.name !== "vx");
  for (const ws of sheets) {
    let head = 0;
    const col: Partial<
      Record<"name" | "type" | "phone" | "notes" | "key" | "kids" | "ages" | "in" | "out", number>
    > = {};
    ws.eachRow((row, n) => {
      if (head) return;
      row.eachCell((cell, c) => {
        const h = text(cell.value).trim();
        if (h.startsWith("اسم المستلم")) col.name = c;
        else if (h.startsWith("نوع الغرفة")) col.type = c;
        else if (h.startsWith("التليفون")) col.phone = c;
        else if (h.startsWith("ملاحظات")) col.notes = c;
        else if (h.startsWith("عدد الأطفال")) col.kids = c;
        else if (h.startsWith("سن الأطفال")) col.ages = c;
        else if (h.startsWith("الدخول")) col.in = c;
        else if (h.startsWith("الخروج")) col.out = c;
        else if (h === "key") col.key = c;
      });
      if (col.name) head = n;
    });
    if (!head) continue;
    const rows: ParsedRow[] = [];
    for (let n = head + 1; n <= Math.min(ws.rowCount, head + 600); n++) {
      const row = ws.getRow(n);
      const get = (k: keyof typeof col) => {
        const c = col[k];
        return c ? text(row.getCell(c).value).trim() : "";
      };
      rows.push({
        row: n,
        key: get("key"),
        type: get("type"),
        name: get("name"),
        phone: get("phone"),
        notes: get("notes"),
        kidsCount: get("kids"),
        kidsAges: get("ages"),
        ...(col.in
          ? { checkIn: readSheetDate(get("in")), checkOut: readSheetDate(get("out")) }
          : {}),
      });
    }
    return { reservationId, ref, group, periods, rows };
  }
  throw new Error("مش لاقي عمود «اسم المستلم» في الشيت");
}

// ------------------------------------------------------------------ one sheet for the whole booking
const GROUP_COLS = [
  { header: "#", width: 6 },
  { header: "الفندق", width: 22 },
  { header: "نوع الغرفة", width: 20 },
  { header: "رقم الغرفة", width: 10 },
  { header: "الدخول", width: 13 },
  { header: "الخروج", width: 13 },
  { header: "اسم المستلم", width: 32 },
  { header: "التليفون", width: 17 },
  { header: "عدد الأطفال", width: 11 },
  { header: "سن الأطفال", width: 15 },
  { header: "ملاحظات", width: 30 },
  { header: "key", width: 4 },
] as const;
const GROUP_SHOWN = GROUP_COLS.length - 1;

/** Every room of every hotel period of the booking in one sheet, each row with its dates. */
export async function buildGroupSheet(
  views: readonly BookingDetail[],
  /** made in «إنشاء حجز» (before the booking exists): no booking numbers yet */
  draft = false,
): Promise<Workbook> {
  const first = views[0]!;
  const wb = await newBook();
  const ws = wb.addWorksheet("Rooming List", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: HEAD_ROW }],
    properties: { defaultRowHeight: 20 },
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });
  ws.columns = GROUP_COLS.map((c) => ({ width: c.width }));
  const hotels = [...new Set(views.map((v) => v.hotel.name))].join(" + ");
  ws.mergeCells(1, 1, 1, GROUP_SHOWN);
  ws.getCell(1, 1).value = `شيت المستلمين — ${hotels}`;
  ws.getCell(1, 1).font = { bold: true, size: 16, color: { argb: GREEN } };
  ws.getRow(1).height = 28;
  const lines: [string, string][] = [
    ...(draft
      ? []
      : ([["أرقام الحجز", views.map((v) => v.ref).join(" · ")]] as [string, string][])),
    ["العميل", first.customer.name],
    ...views.map(
      (v, i) =>
        [
          `الفترة ${i + 1}`,
          `${v.hotel.name} · ${periodLabel(v, dateAr)} · ${meal(v.meal_plan)} · ${v.rooms.map((r) => `${r.qty} ${typeLabel(r)}`).join(" + ")}`,
        ] as [string, string],
    ),
    [
      "",
      "اكتب في الخانات الملونة: دخول وخروج كل غرفة (لو اتغيروا، بالشكل 2026-12-03)، اسم المستلم، تليفونه، عدد الأطفال وسن كل طفل (مثلًا: 5، 8)، وأي ملاحظات.",
    ],
  ];
  const head = Math.max(HEAD_ROW, 2 + lines.length);
  lines.forEach(([k, v], i) => {
    const r = 2 + i;
    ws.getCell(r, 1).value = k;
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).font = { bold: true, color: { argb: "FF56655A" } };
    ws.getCell(r, 3).value = v;
    ws.mergeCells(r, 3, r, GROUP_SHOWN);
    ws.getCell(r, 3).alignment = {
      horizontal: "right",
      vertical: "middle",
      wrapText: true,
      readingOrder: "rtl",
    };
    if (!k) ws.getCell(r, 3).font = { color: { argb: "FF3C7A4E" } };
  });
  const hr = ws.getRow(head);
  GROUP_COLS.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });
  hr.height = 22;
  if (head !== HEAD_ROW) ws.views = [{ rightToLeft: true, state: "frozen", ySplit: head }];

  let n = 0;
  views.forEach((v, pi) => {
    for (const r of sheetRooms(v.rooms)) {
      n++;
      const row = ws.getRow(head + n);
      row.values = [
        n,
        v.hotel.name,
        r.type,
        r.number,
        v.check_in,
        v.check_out,
        r.name,
        r.phone,
        r.kids.length,
        agesText(r.kids),
        r.notes,
        groupKey(v.reservation_id, r.key),
      ];
      for (let c = 1; c <= GROUP_SHOWN; c++) {
        const cell = row.getCell(c);
        cell.border = boxed;
        cell.alignment = {
          vertical: "middle",
          horizontal: c <= 6 || c === 9 || c === 10 ? "center" : "right",
        };
        // dates are typed too (owner 2026-11-19: «23adel date aw ay 7aga w system yafhmhaa»)
        if (c >= 5) {
          cell.protection = { locked: false };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIME } };
        } else if (pi % 2 === 1) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F7F2" } };
        }
        if (c === 5 || c === 6 || c === 8 || c === 10) cell.numFmt = "@";
      }
      row.getCell(9).dataValidation = {
        type: "whole",
        operator: "between",
        allowBlank: true,
        formulae: [0, 9],
        showErrorMessage: true,
        errorTitle: "عدد الأطفال",
        error: "اكتب رقم من 0 لحد 9",
      };
    }
  });
  ws.getColumn(GROUP_SHOWN + 1).hidden = true;
  ws.getColumn(GROUP_SHOWN + 1).eachCell((c) => {
    c.numFmt = ";;;";
  });
  const metaWs = wb.addWorksheet("vx", { state: "veryHidden" });
  metaWs.getCell("A1").value = MARK_GROUP;
  metaWs.getCell("A2").value = views.map((v) => v.reservation_id).join(",");
  metaWs.getCell("A3").value = views.map((v) => v.ref).join(" · ");
  if (draft)
    metaWs.getCell("A4").value = JSON.stringify(
      views.map((v) => ({
        id: v.reservation_id,
        hotel: v.hotel.name,
        check_in: v.check_in,
        check_out: v.check_out,
      })),
    );
  await ws.protect("", {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatColumns: true,
    formatRows: true,
  });
  return wb;
}

export async function downloadGroupSheet(views: readonly BookingDetail[], draft = false) {
  const name = draft
    ? `${views[0]!.hotel.name}-${views[0]!.check_in}`
    : views.map((v) => v.ref).join("+");
  await download(await buildGroupSheet(views, draft), `Rooming-List-${safe(name)}.xlsx`);
}

// ------------------------------------------------------------------ any sheet (the customer's own)
/** Is it our sheet (hidden «vx» mark)? If not, its biggest worksheet as plain text cells. */
export async function readTable(
  file: File,
  maxRows = 2000,
): Promise<{ ours: boolean; table: string[][] }> {
  if (/\.csv$/i.test(file.name)) return { ours: false, table: parseCsv(await file.text()) };
  const wb = await newBook();
  try {
    await wb.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error("الملف مش Excel (.xlsx) أو CSV — لو .xls احفظه من Excel بصيغة .xlsx");
  }
  const meta = wb.getWorksheet("vx");
  const mark = meta ? text(meta.getCell("A1").value) : "";
  if (mark === MARK || mark === MARK_GROUP) return { ours: true, table: [] };
  let best: string[][] = [];
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== "visible") continue;
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      if (n > maxRows) return;
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        cells[c - 1] = text(cell.value).trim();
      });
      rows[n - 1] = Array.from(cells, (x) => x ?? "");
    });
    const table = Array.from(rows, (r) => r ?? []);
    if (table.filter((r) => r.some(Boolean)).length > best.filter((r) => r.some(Boolean)).length)
      best = table;
  }
  if (!best.length) throw new Error("الملف فاضي");
  return { ours: false, table: best };
}

/** A small CSV reader (quotes, commas or semicolons). */
export function parseCsv(src: string): string[][] {
  const sep =
    (src.split("\n")[0] ?? "").split(";").length > (src.split("\n")[0] ?? "").split(",").length
      ? ";"
      : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = src.charCodeAt(0) === 0xfeff ? src.slice(1) : src;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell.trim());
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    out.push(row);
  }
  return out;
}
