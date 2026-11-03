import type { Account } from "@/features/ledger/model";

// Finance controls: pure helpers for expenses, supplier bills and the bank statement import.

// ───────────── bank statement import ─────────────

export type BankField =
  "date" | "description" | "reference" | "amount" | "debit" | "credit" | "balance";
export type Mapping = Partial<Record<BankField, number>>;
export type BankRow = {
  date: string;
  description: string;
  reference: string;
  amount: number;
  balance?: number;
};

export const FIELD_LABEL: Record<BankField, string> = {
  date: "التاريخ",
  description: "البيان",
  reference: "المرجع / رقم العملية",
  amount: "المبلغ (+ / −)",
  debit: "مدين (خارج)",
  credit: "دائن (داخل)",
  balance: "الرصيد",
};

const WORDS: Record<BankField, RegExp> = {
  date: /date|تاريخ|value\s*date|posting/i,
  description: /desc|narr|details|بيان|تفاصيل|وصف|particular/i,
  reference: /ref|مرجع|رقم\s*العملية|cheque|check|transaction\s*id/i,
  amount: /^amount$|^المبلغ$|^مبلغ$/i,
  debit: /debit|withdraw|مدين|سحب|خصم|out/i,
  credit: /credit|deposit|دائن|إيداع|ايداع|in$/i,
  balance: /balance|رصيد/i,
};

/** Best guess of which column holds what, from the header row. */
export function guessColumns(headers: readonly string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<number>();
  const order: BankField[] = [
    "balance",
    "date",
    "reference",
    "debit",
    "credit",
    "amount",
    "description",
  ];
  for (const f of order) {
    const i = headers.findIndex((h, j) => !used.has(j) && WORDS[f].test(String(h ?? "").trim()));
    if (i >= 0) {
      m[f] = i;
      used.add(i);
    }
  }
  return m;
}

/** "1,234.50", "(1,234.50)", "-1234.5", "1234.50 CR", "1.234,50" → number (NaN when empty). */
export function parseAmount(v: unknown): number {
  if (typeof v === "number") return v;
  let s = String(v ?? "").trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (/\bDR\b|مدين/i.test(s)) neg = true;
  s = s.replace(/[^\d.,-]/g, "");
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  // 1.234,50 (comma decimals) vs 1,234.50
  if (/,\d{1,2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Excel serial, Date, "2026-11-03", "03/11/2026", "3-11-26", "03 Nov 2026" → "YYYY-MM-DD" ("" when not a date). Day first. */
export function parseDate(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime()))
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{2,4})/);
  if (m) {
    const mo = MON.indexOf(m[2]!.toLowerCase()) + 1;
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (mo > 0) return `${y}-${pad(mo)}-${pad(Number(m[1]))}`;
  }
  return "";
}

/** Rows of cells → statement lines; rows without a date or an amount are skipped (headers, totals). */
export function toBankRows(
  rows: readonly (readonly unknown[])[],
  map: Mapping,
): { rows: BankRow[]; skipped: number } {
  const out: BankRow[] = [];
  let skipped = 0;
  const cell = (r: readonly unknown[], f: BankField) =>
    map[f] === undefined ? undefined : r[map[f]!];
  for (const r of rows) {
    const date = parseDate(cell(r, "date"));
    let amount = NaN;
    if (map.amount !== undefined) amount = parseAmount(cell(r, "amount"));
    else {
      const d = parseAmount(cell(r, "debit"));
      const c = parseAmount(cell(r, "credit"));
      amount = (Number.isNaN(c) ? 0 : Math.abs(c)) - (Number.isNaN(d) ? 0 : Math.abs(d));
    }
    if (!date || !Number.isFinite(amount) || Math.abs(amount) < 0.005) {
      skipped++;
      continue;
    }
    const bal = parseAmount(cell(r, "balance"));
    out.push({
      date,
      description: String(cell(r, "description") ?? "")
        .trim()
        .slice(0, 500),
      reference: String(cell(r, "reference") ?? "")
        .trim()
        .slice(0, 120),
      amount: Math.round(amount * 100) / 100,
      ...(Number.isFinite(bal) ? { balance: Math.round(bal * 100) / 100 } : {}),
    });
  }
  return { rows: out, skipped };
}

/** The mapping is usable: a date and either one amount column or debit/credit. */
export function mappingProblem(map: Mapping): string | null {
  if (map.date === undefined) return "حدد عمود التاريخ";
  if (map.amount === undefined && map.debit === undefined && map.credit === undefined)
    return "حدد عمود المبلغ، أو عمودي المدين والدائن";
  return null;
}

/** First row that looks like a header (has a date-ish and an amount-ish word) within the first 15 rows. */
export function headerRow(rows: readonly (readonly unknown[])[]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const g = guessColumns((rows[i] ?? []).map((c) => String(c ?? "")));
    if (
      g.date !== undefined &&
      (g.amount !== undefined || g.debit !== undefined || g.credit !== undefined)
    )
      return i;
  }
  return 0;
}

// ───────────── expenses ─────────────

export type ExpenseLine = {
  account_id: string;
  cost_center_id: string | null;
  month: string;
  amount: number;
};

/** Account × cost centre table for the period (amounts summed over months). */
export function pivotExpenses(rows: readonly ExpenseLine[]) {
  const centers = new Set<string>();
  const byAcc = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const c = r.cost_center_id ?? "";
    centers.add(c);
    const m = byAcc.get(r.account_id) ?? new Map<string, number>();
    m.set(c, Math.round(((m.get(c) ?? 0) + Number(r.amount)) * 100) / 100);
    byAcc.set(r.account_id, m);
  }
  const cols = [...centers].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  const lines = [...byAcc.entries()].map(([account, m]) => ({
    account,
    cells: cols.map((c) => m.get(c) ?? 0),
    total: Math.round([...m.values()].reduce((s, v) => s + v, 0) * 100) / 100,
  }));
  lines.sort((a, b) => b.total - a.total);
  const colTotals = cols.map(
    (_, i) => Math.round(lines.reduce((s, l) => s + (l.cells[i] ?? 0), 0) * 100) / 100,
  );
  return {
    cols,
    lines,
    colTotals,
    total: Math.round(colTotals.reduce((s, v) => s + v, 0) * 100) / 100,
  };
}

export const CENTER_KIND: Record<string, string> = {
  branch: "فرع",
  department: "قسم",
  campaign: "حملة",
  project: "مشروع",
  other: "أخرى",
};

// ───────────── supplier bills ─────────────

export const BILL_LINE_STATUS: Record<string, { label: string; tone: string }> = {
  match: { label: "مطابق", tone: "bg-good/12 text-good" },
  pending: { label: "فيه فرق", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  disputed: { label: "معترضين", tone: "bg-bad/12 text-bad" },
  accepted: { label: "اتقبل", tone: "bg-sky-500/12 text-sky-800 dark:text-sky-300" },
};

export type BillDraftLine = {
  line_id: string;
  expected: number | null;
  billed: string;
  picked: boolean;
};

export function billDraftTotals(lines: readonly BillDraftLine[]) {
  const picked = lines.filter((l) => l.picked);
  const billed = picked.reduce((s, l) => s + (Number(l.billed) || 0), 0);
  const expected = picked.reduce((s, l) => s + (l.expected ?? 0), 0);
  const diffs = picked.filter(
    (l) => l.expected === null || Math.abs((Number(l.billed) || 0) - l.expected) >= 0.01,
  ).length;
  return {
    count: picked.length,
    billed: Math.round(billed * 100) / 100,
    expected: Math.round(expected * 100) / 100,
    diff: Math.round((billed - expected) * 100) / 100,
    diffs,
  };
}

export function billDraftProblem(
  no: string,
  date: string,
  lines: readonly BillDraftLine[],
): string | null {
  if (!no.trim()) return "اكتب رقم فاتورة المورد";
  if (!date) return "اختار تاريخ الفاتورة";
  const picked = lines.filter((l) => l.picked);
  if (!picked.length) return "علّم الحجوزات اللي الفاتورة عليها";
  if (picked.some((l) => l.billed.trim() === "" || !(Number(l.billed) >= 0)))
    return "اكتب مبلغ الفاتورة لكل حجز متعلّم";
  return null;
}

/** Leaf accounts money can be spent on: expenses, plus fixed assets (group 15). */
export function spendAccounts(accounts: readonly Account[]): Account[] {
  const fixed = accounts.find((a) => a.code === "15")?.id;
  return accounts
    .filter(
      (a) =>
        !a.is_group &&
        a.is_active &&
        (a.type === "expense" || (a.type === "asset" && a.parent_id === fixed)),
    )
    .sort((a, b) => a.code.localeCompare(b.code));
}
