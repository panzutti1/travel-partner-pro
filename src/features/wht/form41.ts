// «نموذج 41» (owner 2026-11-30): the quarter's withholding tax per supplier for the accountant, and what was paid in.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Company } from "@/features/company/api";

export type Form41Row = {
  party_id: string;
  code: string;
  name: string;
  tax_id: string;
  address: string;
  kind: string;
  rate: number | null;
  count: number;
  gross: number;
  base: number;
  amount: number;
  first: string;
  last: string;
  notices: string | null;
};
export type Form41Payment = {
  id: string;
  date: string;
  amount: number;
  ref: string;
  transfer_ref: string;
  account: string | null;
  notes: string;
  by: string | null;
};
export type Form41 = {
  year: number;
  quarter: number;
  from: string;
  to: string;
  due: string;
  rows: Form41Row[];
  total: number;
  remitted: number;
  payments: Form41Payment[];
  ledger_balance: number;
};

function fail(error: { message?: string } | null, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : fallback);
}

export function form41Query(year: number, quarter: number, enabled: boolean) {
  return queryOptions({
    queryKey: ["wht", "form41", year, quarter] as const,
    queryFn: async (): Promise<Form41> => {
      const r = await supabase.rpc("wht_form41" as never, { _year: year, _quarter: quarter } as never);
      if (r.error) fail(r.error, "تعذر تحميل نموذج 41.");
      const f = r.data as unknown as Form41;
      return {
        ...f,
        total: Number(f.total),
        remitted: Number(f.remitted),
        ledger_balance: Number(f.ledger_balance),
        rows: (f.rows ?? []).map((x) => ({
          ...x,
          count: Number(x.count),
          gross: Number(x.gross),
          base: Number(x.base),
          amount: Number(x.amount),
          rate: x.rate == null ? null : Number(x.rate),
        })),
        payments: (f.payments ?? []).map((p) => ({ ...p, amount: Number(p.amount) })),
      };
    },
    enabled,
  });
}

export async function remitWht(a: {
  key: string;
  year: number;
  quarter: number;
  account: string;
  method: string;
  amount: number;
  date: string;
  transferRef: string;
  notes: string;
}) {
  const r = await supabase.rpc(
    "wht_remit" as never,
    {
      _key: a.key,
      _year: a.year,
      _quarter: a.quarter,
      _account: a.account,
      _method: a.method,
      _amount: a.amount,
      _date: a.date,
      _transfer_ref: a.transferRef,
      _notes: a.notes,
    } as never,
  );
  if (r.error) fail(r.error, "تعذر تسجيل التوريد.");
  return r.data as unknown as { id: string; ref: string; duplicate: boolean };
}

/** the quarter a day falls in */
export function quarterOf(day: string): { year: number; quarter: number } {
  const [y, m] = day.split("-").map(Number);
  return { year: y ?? 2000, quarter: Math.floor(((m ?? 1) - 1) / 3) + 1 };
}
/** the quarter before (the one usually being filed) */
export function previousQuarter(q: { year: number; quarter: number }) {
  return q.quarter === 1 ? { year: q.year - 1, quarter: 4 } : { year: q.year, quarter: q.quarter - 1 };
}
/** the first and last day of a quarter, for a period notice (owner 2026-11-30: by the stay's start day) */
export function quarterRange(year: number, quarter: number): { from: string; to: string } {
  const m = (quarter - 1) * 3 + 1;
  const last = new Date(Date.UTC(year, m + 2, 0)).getUTCDate();
  const mm = (n: number) => String(n).padStart(2, "0");
  return { from: `${year}-${mm(m)}-01`, to: `${year}-${mm(m + 2)}-${last}` };
}
export const QUARTER_NAMES = ["", "الربع الأول (يناير – مارس)", "الربع التاني (أبريل – يونيو)", "الربع التالت (يوليو – سبتمبر)", "الربع الرابع (أكتوبر – ديسمبر)"];

export const FORM41_HEAD = [
  "م",
  "اسم المورد",
  "الرقم الضريبي",
  "العنوان",
  "نوع التعامل",
  "عدد التعاملات",
  "إجمالي التعاملات",
  "القيمة قبل الضريبة",
  "نسبة الخصم",
  "المبلغ المخصوم",
  "الإشعارات",
];
export function form41Lines(f: Form41): (string | number)[][] {
  return f.rows.map((r, i) => [
    i + 1,
    r.name,
    r.tax_id || "—",
    r.address || "",
    r.kind,
    r.count,
    r.gross,
    r.base,
    r.rate == null ? "متعدد" : `${r.rate}%`,
    r.amount,
    r.notices ?? "",
  ]);
}
export const missingTax = (f: Form41) => f.rows.filter((r) => !r.tax_id.trim()).length;

export async function form41Xlsx(f: Form41, company: Company): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const ws = wb.addWorksheet(`نموذج 41 - ${f.quarter}-${f.year}`, { views: [{ rightToLeft: true, state: "frozen", ySplit: 5 }] });
  const n = FORM41_HEAD.length;
  const brand = (company.brand_color || "#1F4A33").replace("#", "");
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${company.legal_name?.trim() || company.name} — نموذج 41 (الخصم تحت حساب الضريبة)`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
  ws.mergeCells(2, 1, 2, n);
  ws.getCell(2, 1).value =
    `${QUARTER_NAMES[f.quarter]} ${f.year} · من ${f.from} إلى ${f.to} · آخر ميعاد ${f.due}` +
    (company.tax_id ? ` · ب.ض ${company.tax_id}` : "") +
    (company.commercial_registration ? ` · س.ت ${company.commercial_registration}` : "");
  ws.mergeCells(3, 1, 3, n);
  ws.getCell(3, 1).value = `الإجمالي المخصوم ${f.total.toFixed(2)} · اتورد ${f.remitted.toFixed(2)} · الباقي ${(f.total - f.remitted).toFixed(2)}`;
  const head = ws.getRow(5);
  FORM41_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  let row = 6;
  for (const line of form41Lines(f)) {
    const r = ws.getRow(row++);
    line.forEach((v, i) => {
      const c = r.getCell(i + 1);
      c.value = v;
      if (typeof v === "number" && i >= 6) c.numFmt = "#,##0.00";
    });
  }
  const t = ws.getRow(row);
  t.getCell(2).value = "الإجمالي";
  t.getCell(6).value = f.rows.reduce((s, r) => s + r.count, 0);
  t.getCell(7).value = f.rows.reduce((s, r) => s + r.gross, 0);
  t.getCell(8).value = f.rows.reduce((s, r) => s + r.base, 0);
  t.getCell(10).value = f.total;
  [7, 8, 10].forEach((i) => (t.getCell(i).numFmt = "#,##0.00"));
  t.font = { bold: true };
  [5, 34, 16, 30, 12, 10, 16, 16, 10, 16, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ------------------------------------------------------------------ customers who withheld 3% from us (owner 2026-11-30)
export type CustWhtRow = {
  party_id: string;
  code: string;
  name: string;
  tax_id: string;
  address: string;
  rate: number | null;
  count: number;
  gross: number;
  base: number;
  amount: number;
  /** entries whose customer notice arrived */
  received: number;
  amount_received: number;
  bookings: string | null;
};
export type CustWhtQuarter = {
  year: number;
  quarter: number;
  from: string;
  to: string;
  rows: CustWhtRow[];
  total: number;
  /** of the quarter's total, the customers' notices that arrived */
  received: number;
  /** what customers withheld for us, all quarters, minus what was used in a return */
  ledger_balance: number;
  withheld_all: number;
  offsets: { id: string; date: string; amount: number; period: string; notes: string; ref: string; by: string | null }[];
};

export function custWhtQuarterQuery(year: number, quarter: number, enabled: boolean) {
  return queryOptions({
    queryKey: ["wht", "cust-quarter", year, quarter] as const,
    queryFn: async (): Promise<CustWhtQuarter> => {
      const r = await supabase.rpc("cust_wht_quarter" as never, { _year: year, _q: quarter } as never);
      if (r.error) fail(r.error, "تعذر تحميل خصومات العملاء.");
      const f = r.data as unknown as CustWhtQuarter;
      return {
        ...f,
        total: Number(f.total),
        received: Number(f.received ?? 0),
        ledger_balance: Number(f.ledger_balance),
        withheld_all: Number(f.withheld_all ?? 0),
        offsets: (f.offsets ?? []).map((o) => ({ ...o, amount: Number(o.amount) })),
        rows: (f.rows ?? []).map((x) => ({
          ...x,
          received: Number(x.received ?? 0),
          amount_received: Number(x.amount_received ?? 0),
          count: Number(x.count),
          gross: Number(x.gross),
          base: Number(x.base),
          amount: Number(x.amount),
          rate: x.rate == null ? null : Number(x.rate),
        })),
      };
    },
    enabled,
  });
}

export const CUST_WHT_HEAD = [
  "م",
  "اسم العميل",
  "الرقم الضريبي",
  "العنوان",
  "عدد التعاملات",
  "إجمالي التعاملات",
  "القيمة قبل الضريبة",
  "نسبة الخصم",
  "المبلغ المخصوم لصالحنا",
  "الإشعارات اللي وصلت",
  "الحجوزات",
];
export function custWhtLines(f: CustWhtQuarter): (string | number)[][] {
  return f.rows.map((r, i) => [
    i + 1,
    r.name,
    r.tax_id || "—",
    r.address || "",
    r.count,
    r.gross,
    r.base,
    r.rate == null ? "متعدد" : `${r.rate}%`,
    r.amount,
    `${r.received} من ${r.count}`,
    r.bookings ?? "",
  ]);
}

export async function custWhtXlsx(f: CustWhtQuarter, company: Company): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const ws = wb.addWorksheet(`خصم العملاء - ${f.quarter}-${f.year}`, { views: [{ rightToLeft: true, state: "frozen", ySplit: 5 }] });
  const n = CUST_WHT_HEAD.length;
  const brand = (company.brand_color || "#1F4A33").replace("#", "");
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${company.legal_name?.trim() || company.name} — خصم تحت حساب الضريبة خصمه العملاء لصالحنا`;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
  ws.mergeCells(2, 1, 2, n);
  ws.getCell(2, 1).value =
    `${QUARTER_NAMES[f.quarter]} ${f.year} · من ${f.from} إلى ${f.to}` +
    (company.tax_id ? ` · ب.ض ${company.tax_id}` : "") +
    (company.commercial_registration ? ` · س.ت ${company.commercial_registration}` : "");
  ws.mergeCells(3, 1, 3, n);
  ws.getCell(3, 1).value = `إجمالي اللي اتخصم مننا في الربع ${f.total.toFixed(2)} — رصيد لينا عند مصلحة الضرائب (يتخصم من ضرايبنا)`;
  const head = ws.getRow(5);
  CUST_WHT_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  let row = 6;
  for (const line of custWhtLines(f)) {
    const r = ws.getRow(row++);
    line.forEach((v, i) => {
      const c = r.getCell(i + 1);
      c.value = v;
      if (typeof v === "number" && i >= 5) c.numFmt = "#,##0.00";
    });
  }
  const t = ws.getRow(row);
  t.getCell(2).value = "الإجمالي";
  t.getCell(5).value = f.rows.reduce((s, r) => s + r.count, 0);
  t.getCell(6).value = f.rows.reduce((s, r) => s + r.gross, 0);
  t.getCell(7).value = f.rows.reduce((s, r) => s + r.base, 0);
  t.getCell(9).value = f.total;
  [6, 7, 9].forEach((i) => (t.getCell(i).numFmt = "#,##0.00"));
  t.font = { bold: true };
  [5, 34, 16, 30, 10, 16, 16, 10, 18, 14, 30].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ------------------------------------------------------------------ the executive «الضرائب» card + 1270 in the return
export type StrategyTax = {
  supplier_withheld: number;
  supplier_held: number;
  remitted: number;
  customer_withheld: number;
  customer_balance: number;
  notices_missing: number;
  offset: number;
};
export function strategyTaxQuery(from: string, to: string) {
  return queryOptions({
    queryKey: ["wht", "strategy-tax", from, to] as const,
    queryFn: async (): Promise<StrategyTax> => {
      const r = await supabase.rpc("strategy_tax" as never, { _from: from, _to: to } as never);
      if (r.error) fail(r.error, "تعذر تحميل الضرائب.");
      const t = r.data as unknown as Record<keyof StrategyTax, number>;
      return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Number(v)])) as StrategyTax;
    },
    retry: false,
  });
}
export async function recordOffset(a: { key: string; amount: number; date: string; period: string; notes: string }) {
  const r = await supabase.rpc("wht_offset_record" as never, {
    _key: a.key, _amount: a.amount, _date: a.date, _period: a.period, _notes: a.notes,
  } as never);
  if (r.error) fail(r.error, "تعذر تسجيل التسوية.");
  return r.data as unknown as { left: number; duplicate: boolean };
}
