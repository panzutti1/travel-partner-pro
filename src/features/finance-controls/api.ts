// Finance controls: expenses, supplier bills, bank reconciliation (reads + writes).
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { ledgerKeys } from "@/features/ledger/api";
import type { BankRow, ExpenseLine } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nul = <T>(v: T | null | undefined) => (v ?? null) as unknown as T & string;
const num = (v: unknown) => Number(v ?? 0) || 0;

export const fcKeys = {
  all: ["fc"] as const,
  expenses: (from: string, to: string) => ["fc", "expenses", from, to] as const,
  report: (from: string, to: string, cur: string) => ["fc", "exp-report", from, to, cur] as const,
  bills: (q: string, status: string) => ["fc", "bills", q, status] as const,
  openLines: (supplier: string) => ["fc", "open-lines", supplier] as const,
  bank: (account: string) => ["fc", "bank", account] as const,
  candidates: (line: string) => ["fc", "cand", line] as const,
};

export const refreshFinance = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: fcKeys.all }),
    qc.invalidateQueries({ queryKey: ledgerKeys.all }),
    qc.invalidateQueries({ queryKey: ["fin"] }),
  ]);

// ───────────── expenses ─────────────

export type Expense = {
  id: string;
  ref: string;
  doc_date: string;
  status: string;
  amount: number;
  currency: string;
  payee: string;
  notes: string;
  receipt_path: string;
  cash_account_id: string;
  cash_account_name: string;
  account_id: string;
  cost_center_id: string | null;
  cost_center_name: string | null;
  request_ref: string | null;
  request_text: string | null;
  request_receipt: string | null;
  created_by_name: string | null;
};
export type Recurring = {
  id: string;
  name: string;
  expense_account_id: string;
  cost_center_id: string | null;
  cash_account_id: string;
  cash_account_name: string;
  currency: string;
  amount: number;
  day_of_month: number;
  payee: string;
  is_active: boolean;
  last_month: string | null;
  due: boolean;
};
export type CostCenter = { id: string; name: string; kind: string; is_active: boolean };

export function expensesQuery(from: string, to: string) {
  return queryOptions({
    queryKey: fcKeys.expenses(from, to),
    queryFn: async () => {
      const r = await supabase.rpc("expenses_overview", {
        _from: nul(from || null),
        _to: nul(to || null),
      });
      if (r.error) fail(r.error, "تعذر تحميل المصروفات.");
      const d = (r.data ?? {}) as {
        expenses?: Expense[];
        recurring?: Recurring[];
        cost_centers?: CostCenter[];
      };
      return {
        expenses: (d.expenses ?? []).map((e) => ({ ...e, amount: num(e.amount) })),
        recurring: (d.recurring ?? []).map((e) => ({ ...e, amount: num(e.amount) })),
        costCenters: d.cost_centers ?? [],
      };
    },
    placeholderData: (prev) => prev,
  });
}

export function expenseReportQuery(from: string, to: string, currency = "EGP") {
  return queryOptions({
    queryKey: fcKeys.report(from, to, currency),
    queryFn: async (): Promise<ExpenseLine[]> => {
      const r = await supabase.rpc("expense_report", { _from: from, _to: to, _currency: currency });
      if (r.error) fail(r.error, "تعذر تحميل تقرير المصروفات.");
      return (r.data ?? []).map((x) => ({ ...x, amount: num(x.amount) }));
    },
    placeholderData: (prev) => prev,
  });
}

export async function uploadFinanceFile(
  folder: "expenses" | "supplier-invoices",
  file: File,
): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type))
    throw new Error("الملف لازم يكون صورة (JPG/PNG/WEBP) أو PDF");
  if (file.size > 10 * 1024 * 1024) throw new Error("الملف أكبر من 10 ميجا");
  const ext =
    file.type === "application/pdf"
      ? "pdf"
      : file.type.split("/")[1] === "png"
        ? "png"
        : file.type.split("/")[1] === "webp"
          ? "webp"
          : "jpg";
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("finance-files")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الملف: ${up.error.message}`);
  return path;
}

export async function financeFileUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("finance-files").createSignedUrl(path, 300);
  if (r.error || !r.data) throw new Error("تعذر فتح الملف");
  return r.data.signedUrl;
}

export async function recordExpense(a: {
  key: string;
  cash: string;
  expense: string;
  costCenter: string;
  amount: number;
  date: string;
  payee: string;
  notes: string;
  receipt: string;
  recurring?: string;
}) {
  const r = await supabase.rpc("expense_record", {
    _key: a.key,
    _cash: a.cash,
    _expense: a.expense,
    _cost_center: nul(a.costCenter || null),
    _amount: a.amount,
    _date: a.date,
    _payee: a.payee,
    _notes: a.notes,
    _receipt_path: a.receipt,
    _recurring: nul(a.recurring || null),
  });
  if (r.error) fail(r.error, "تعذر تسجيل المصروف.");
  return r.data as { id: string; ref: string };
}

export async function saveCostCenter(p: {
  id?: string;
  name: string;
  kind: string;
  is_active?: boolean;
}) {
  const r = await supabase.rpc("cost_center_save", { p });
  if (r.error) fail(r.error, "تعذر حفظ مركز التكلفة.");
  return r.data;
}

export async function saveRecurring(p: Record<string, unknown>) {
  const r = await supabase.rpc("recurring_expense_save", { p: p as never });
  if (r.error) fail(r.error, "تعذر حفظ المصروف الثابت.");
  return r.data;
}

export async function reverseDocument(key: string, doc: string, reason: string) {
  const r = await supabase.rpc("fin_reverse", { _key: key, _doc: doc, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء المستند.");
  return r.data;
}

// ───────────── supplier bills ─────────────

export type OpenLine = {
  line_id: string;
  line_kind: string;
  reservation_id: string;
  ref: string;
  currency: string;
  line_status: string;
  expected: number | null;
  supplier_id: string;
  supplier_name: string;
  start_date: string | null;
  end_date: string | null;
  title: string;
  customer_name: string | null;
  lead_guest: string | null;
  paid: number;
  done: boolean;
};
export type BillLine = {
  id: string;
  reservation_id: string;
  ref: string;
  line_kind: string;
  line_id: string;
  expected: number | null;
  billed: number;
  current_cost: number | null;
  status: string;
  decision_note: string;
  decided_by_name: string | null;
  customer_name: string | null;
  title: string;
  start_date: string | null;
};
export type Bill = {
  id: string;
  ref: string;
  supplier_party_id: string;
  supplier_name: string;
  invoice_no: string;
  invoice_date: string;
  currency: string;
  total: number;
  expected: number;
  file_path: string;
  notes: string;
  status: string;
  created_at: string;
  created_by_name: string | null;
  cancel_reason: string;
  pending: number;
  disputed: number;
  lines: BillLine[];
};

export function openLinesQuery(supplier: string) {
  return queryOptions({
    queryKey: fcKeys.openLines(supplier),
    queryFn: async (): Promise<OpenLine[]> => {
      const r = await supabase.rpc("supplier_bill_open_lines", {
        _supplier: nul(supplier || null),
      });
      if (r.error) fail(r.error, "تعذر تحميل حجوزات المورد.");
      return ((r.data as unknown as OpenLine[] | null) ?? []).map((l) => ({
        ...l,
        expected: l.expected === null ? null : num(l.expected),
        paid: num(l.paid),
      }));
    },
  });
}

export function billsQuery(q: string, status: string) {
  return queryOptions({
    queryKey: fcKeys.bills(q, status),
    queryFn: async (): Promise<Bill[]> => {
      const r = await supabase.rpc("supplier_bills_list", { _q: q, _status: status });
      if (r.error) fail(r.error, "تعذر تحميل فواتير الموردين.");
      return ((r.data as unknown as Bill[] | null) ?? []).map((b) => ({
        ...b,
        total: num(b.total),
        expected: num(b.expected),
        lines: (b.lines ?? []).map((l) => ({
          ...l,
          billed: num(l.billed),
          expected: l.expected === null ? null : num(l.expected),
          current_cost: l.current_cost === null ? null : num(l.current_cost),
        })),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export async function createBill(a: {
  key: string;
  supplier: string;
  invoiceNo: string;
  date: string;
  currency: string;
  file: string;
  notes: string;
  lines: { line_id: string; billed: number }[];
}) {
  const r = await supabase.rpc("supplier_bill_create", {
    _key: a.key,
    _supplier: a.supplier,
    _invoice_no: a.invoiceNo,
    _date: a.date,
    _currency: a.currency,
    _file_path: a.file,
    _notes: a.notes,
    _lines: a.lines,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الفاتورة.");
  return r.data as { id: string; ref: string; differences: number; total: number };
}

export async function decideBillLine(line: string, action: "accept" | "dispute", note: string) {
  const r = await supabase.rpc("supplier_bill_decide", {
    _line: line,
    _action: action,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data;
}

export async function cancelBill(id: string, reason: string) {
  const r = await supabase.rpc("supplier_bill_cancel", { _id: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الفاتورة.");
}

// ───────────── bank reconciliation ─────────────

export type StatementLine = {
  id: string;
  line_date: string;
  description: string;
  reference: string;
  amount: number;
  balance: number | null;
  status: "open" | "matched" | "ignored";
  match_kind: string;
  note: string;
  movement_id: string | null;
  document_ref: string | null;
  document_kind: string | null;
  document_id: string | null;
  counterparty: string | null;
  movement_date: string | null;
};
export type BookOnly = {
  movement_id: string;
  movement_date: string;
  amount: number;
  document_ref: string;
  document_kind: string;
  document_id: string;
  counterparty: string;
  transfer_ref: string;
  notes: string;
};
export type Reconciliation = {
  account: { id: string; name: string; currency: string; bank_name: string };
  first_date: string | null;
  book_balance: number;
  statement_balance: number | null;
  statement_date: string | null;
  lines: StatementLine[];
  book_only: BookOnly[];
};
export type Candidate = {
  movement_id: string;
  movement_date: string;
  amount: number;
  document_ref: string;
  document_kind: string;
  counterparty: string;
  transfer_ref: string;
  notes: string;
  exact: boolean;
  gap: number;
};

export function bankQuery(account: string) {
  return queryOptions({
    queryKey: fcKeys.bank(account),
    enabled: Boolean(account),
    queryFn: async (): Promise<Reconciliation> => {
      const r = await supabase.rpc("bank_reconciliation", { _account: account });
      if (r.error) fail(r.error, "تعذر تحميل تسوية البنك.");
      const d = r.data as unknown as Reconciliation;
      return {
        ...d,
        book_balance: num(d.book_balance),
        statement_balance: d.statement_balance === null ? null : num(d.statement_balance),
        lines: (d.lines ?? []).map((l) => ({
          ...l,
          amount: num(l.amount),
          balance: l.balance === null ? null : num(l.balance),
        })),
        book_only: (d.book_only ?? []).map((l) => ({ ...l, amount: num(l.amount) })),
      };
    },
    placeholderData: (prev) => prev,
  });
}

export function candidatesQuery(line: string) {
  return queryOptions({
    queryKey: fcKeys.candidates(line),
    enabled: Boolean(line),
    queryFn: async (): Promise<Candidate[]> => {
      const r = await supabase.rpc("bank_candidates", { _line: line });
      if (r.error) fail(r.error, "تعذر تحميل الحركات.");
      return ((r.data as unknown as Candidate[] | null) ?? []).map((c) => ({
        ...c,
        amount: num(c.amount),
      }));
    },
  });
}

export async function importStatement(account: string, file: string, rows: BankRow[]) {
  const r = await supabase.rpc("bank_import", { _account: account, _file: file, _rows: rows });
  if (r.error) fail(r.error, "تعذر استيراد الكشف.");
  return r.data as { rows: number; added: number; skipped: number; matched: number };
}

export async function bankSet(
  line: string,
  action: "match" | "ignore" | "reopen",
  movement?: string,
  note = "",
) {
  const r = await supabase.rpc("bank_set", {
    _line: line,
    _action: action,
    _movement: nul(movement || null),
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

export async function bankRecordExpense(
  line: string,
  expense: string,
  costCenter: string,
  note: string,
) {
  const r = await supabase.rpc("bank_record_expense", {
    _line: line,
    _expense: nul(expense || null),
    _cost_center: nul(costCenter || null),
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر تسجيل المصروف.");
  return r.data;
}

export async function bankAutoMatch(account: string) {
  const r = await supabase.rpc("bank_auto_match", { _account: account });
  if (r.error) fail(r.error, "تعذر المطابقة.");
  return r.data ?? 0;
}

/** Reads the first sheet of an .xlsx / .csv into rows of cells (exceljs loaded on demand). */
export async function readSheet(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
    const text = await file.text();
    return text
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => splitCsv(l));
  }
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("الملف مفيهوش شيت");
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => {
      if (v && typeof v === "object" && "result" in (v as object))
        return (v as { result: unknown }).result;
      if (v && typeof v === "object" && "text" in (v as object))
        return (v as { text: unknown }).text;
      if (v && typeof v === "object" && "richText" in (v as object))
        return ((v as { richText: { text: string }[] }).richText ?? []).map((t) => t.text).join("");
      return v;
    });
    rows.push(vals);
  });
  return rows;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
