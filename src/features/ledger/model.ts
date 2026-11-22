// The books («الدفاتر»): pure helpers for the chart of accounts, the statements and the profit sheet.
// Amounts from the database are signed debit − credit; statements flip them to the account's natural side.

export type AccountType = "asset" | "liability" | "equity" | "revenue" | "cost" | "expense";

export type Account = {
  id: string;
  code: string;
  name: string;
  type: AccountType | string;
  parent_id: string | null;
  is_group: boolean;
  system_key: string | null;
  is_cash: boolean;
  is_active: boolean;
  notes: string;
  balance: number;
  lines: number;
};

export type TbRow = {
  account_id: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
};

export const TYPE_LABEL: Record<AccountType, string> = {
  asset: "أصول",
  liability: "التزامات",
  equity: "حقوق ملكية",
  revenue: "إيرادات",
  cost: "تكلفة مبيعات",
  expense: "مصروفات",
};

export const SOURCE_LABEL: Record<string, string> = {
  document: "من سند",
  recognition: "من حجز",
  manual: "يدوي",
};

/** Debit-natured accounts grow with debits (assets, cost, expenses); the rest grow with credits. */
export function debitNatured(type: string): boolean {
  return type === "asset" || type === "cost" || type === "expense";
}

/** Signed debit − credit → the amount on the account's own side (positive = normal balance). */
export function natural(type: string, signed: number): number {
  return debitNatured(type) ? signed : -signed;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

const nf = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Accounting amount: negatives in brackets, zero as a dash. */
export function fmt(n: number | null | undefined, zero = "—"): string {
  const v = Number(n ?? 0);
  if (Math.abs(v) < 0.005) return zero;
  return v < 0 ? `(${nf.format(-v)})` : nf.format(v);
}

const nf0 = new Intl.NumberFormat("en-EG", { maximumFractionDigits: 0 });

export function fmt0(n: number | null | undefined, zero = "—"): string {
  const v = Math.round(Number(n ?? 0));
  if (v === 0) return zero;
  return v < 0 ? `(${nf0.format(-v)})` : nf0.format(v);
}

const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

export const CURRENCIES = ["EGP", "USD", "EUR", "SAR"] as const;

/** Reports: «ALL» = every currency at its value in pounds (the books' default). */
export const ALL_CUR = "ALL";
export const REPORT_CURRENCIES: { value: string; label: string }[] = [
  { value: ALL_CUR, label: "كل العملات بالجنيه" },
  ...CURRENCIES.map((c) => ({ value: c, label: c === "EGP" ? "الجنيه بس" : `${c} بس` })),
];
export const curLabel = (c: string) => (c === ALL_CUR ? "بالجنيه" : c);

/** An entry's size in the chosen view: pounds for «ALL», else that currency's own debits. */
export function entryAmount(
  e: {
    total: number;
    lines: readonly { currency: string; debit: number; fx_currency?: string | null }[];
  },
  cur: string,
): number {
  if (cur === ALL_CUR) return e.total;
  return (
    Math.round(
      e.lines.filter((l) => l.currency === cur && !l.fx_currency).reduce((s, l) => s + l.debit, 0) *
        100,
    ) / 100
  );
}

/** An entry belongs to the view when it has a line in that currency (revaluation lines only in «ALL»). */
export const entryInView = (
  e: { lines: readonly { currency: string; fx_currency?: string | null }[] },
  cur: string,
) => cur === ALL_CUR || e.lines.some((l) => l.currency === cur && !l.fx_currency);

export type TreeNode = Account & { depth: number; children: TreeNode[]; total: number };

/**
 * Chart as a tree; every group's total is the sum of what is under it.
 * `values` overrides the leaf amount per account (e.g. a trial-balance column); default `balance`.
 */
export function buildTree(
  accounts: readonly Account[],
  values?: ReadonlyMap<string, number>,
): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  for (const a of accounts)
    byId.set(a.id, {
      ...a,
      depth: 0,
      children: [],
      total: values ? (values.get(a.id) ?? 0) : Number(a.balance) || 0,
    });
  const roots: TreeNode[] = [];
  for (const n of byId.values()) {
    const p = n.parent_id ? byId.get(n.parent_id) : undefined;
    if (p) p.children.push(n);
    else roots.push(n);
  }
  const sortRec = (list: TreeNode[], depth: number): number => {
    list.sort((a, b) => a.code.localeCompare(b.code));
    let sum = 0;
    for (const n of list) {
      n.depth = depth;
      if (n.children.length) n.total = round2(n.total + sortRec(n.children, depth + 1));
      sum += n.total;
    }
    return round2(sum);
  };
  sortRec(roots, 0);
  return roots;
}

/** Depth-first list of a tree (what the chart table shows), skipping the children of collapsed ids. */
export function flatten(
  nodes: readonly TreeNode[],
  collapsed: ReadonlySet<string> = new Set(),
): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (list: readonly TreeNode[]) => {
    for (const n of list) {
      out.push(n);
      if (!collapsed.has(n.id)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** Leaf accounts that can take a manual line (not groups, not cash/bank, active). */
export function postable(accounts: readonly Account[]): Account[] {
  return accounts
    .filter((a) => !a.is_group && !a.is_cash && a.is_active)
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** Suggests the next free code under a group: 6100, 6200 … for a top group; 6110, 6120 … under 6100. */
export function nextCode(group: Account, accounts: readonly Account[]): string {
  const taken = new Set(accounts.map((a) => a.code));
  const base = group.code.replace(/0+$/, "") || group.code;
  const width = Math.max(4, base.length + 1);
  const step = 10 ** Math.max(0, width - base.length - 1);
  for (let i = 1; i < 100; i++) {
    const code = (base + String(i * step).padStart(width - base.length, "0")).slice(0, width);
    if (code.startsWith(base) && !taken.has(code)) return code;
  }
  return base + "99";
}

// ───────────── income statement ─────────────

export type PlLine = { id: string; code: string; name: string; amount: number; months: number[] };
export type PlSection = {
  key: "revenue" | "cost" | "expense";
  title: string;
  lines: PlLine[];
  total: number;
  months: number[];
};
export type IncomeStatement = {
  months: string[];
  sections: PlSection[];
  revenue: number;
  gross: number;
  net: number;
  grossMonths: number[];
  netMonths: number[];
  margin: number | null;
};

/** First day of every month from `from` to `to` (YYYY-MM-01). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4));
  const em = Number(to.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, "0")}-01`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 36) break;
  }
  return out;
}

/** Revenue − cost of sales = gross profit; − expenses = net profit, per month and for the period. */
export function incomeStatement(
  accounts: readonly Account[],
  monthly: readonly { account_id: string; month: string; amount: number }[],
  from: string,
  to: string,
): IncomeStatement {
  const months = monthsBetween(from, to);
  const idx = new Map(months.map((m, i) => [m, i]));
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const lines = new Map<string, PlLine>();
  for (const r of monthly) {
    const a = acc.get(r.account_id);
    if (!a) continue;
    const i = idx.get(r.month.slice(0, 10));
    if (i === undefined) continue;
    let l = lines.get(a.id);
    if (!l) {
      l = { id: a.id, code: a.code, name: a.name, amount: 0, months: months.map(() => 0) };
      lines.set(a.id, l);
    }
    const v = natural(a.type, Number(r.amount) || 0);
    l.months[i] = round2((l.months[i] ?? 0) + v);
    l.amount = round2(l.amount + v);
  }
  const titles = { revenue: "الإيرادات", cost: "تكلفة المبيعات", expense: "المصروفات" } as const;
  const sections: PlSection[] = (["revenue", "cost", "expense"] as const).map((key) => {
    const ls = [...lines.values()]
      .filter((l) => acc.get(l.id)?.type === key)
      .sort((a, b) => a.code.localeCompare(b.code));
    return {
      key,
      title: titles[key],
      lines: ls,
      total: round2(ls.reduce((s, l) => s + l.amount, 0)),
      months: months.map((_, i) => round2(ls.reduce((s, l) => s + (l.months[i] ?? 0), 0))),
    };
  });
  const [rev, cost, exp] = sections as [PlSection, PlSection, PlSection];
  const grossMonths = months.map((_, i) => round2((rev.months[i] ?? 0) - (cost.months[i] ?? 0)));
  const netMonths = months.map((_, i) => round2((grossMonths[i] ?? 0) - (exp.months[i] ?? 0)));
  const gross = round2(rev.total - cost.total);
  const net = round2(gross - exp.total);
  return {
    months,
    sections,
    revenue: rev.total,
    gross,
    net,
    grossMonths,
    netMonths,
    margin: rev.total ? round2((net / rev.total) * 100) : null,
  };
}

// ───────────── balance sheet ─────────────

export type BsLine = { label: string; amount: number; account_id?: string; hint?: string };
export type BsSection = { title: string; lines: BsLine[]; total: number };
export type BalanceSheet = {
  assets: BsSection[];
  liabilities: BsSection[];
  equity: BsSection;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  balanced: boolean;
};

export type PartySplit = { account: string; side: string; parties: number; amount: number };

/**
 * Statement of financial position at a date. Customers and suppliers are split by direction: what
 * customers owe us is an asset, their advances a liability; prepaid suppliers an asset, what we owe them
 * a liability. Profit not yet closed into retained earnings shows as «أرباح الفترة».
 */
export function balanceSheet(
  accounts: readonly Account[],
  closing: ReadonlyMap<string, number>,
  split: readonly PartySplit[],
): BalanceSheet {
  const byKey = new Map(accounts.map((a) => [a.system_key ?? "", a]));
  const tree = buildTree(accounts, closing);
  const flat = flatten(tree);
  const parentOf = new Map(accounts.map((a) => [a.id, a.parent_id]));
  const under = (id: string, rootId: string | undefined): boolean => {
    let p: string | null | undefined = id;
    while (p) {
      if (p === rootId) return true;
      p = parentOf.get(p);
    }
    return false;
  };
  const leafLines = (type: string, skip: (a: TreeNode) => boolean): TreeNode[] =>
    flat.filter((n) => n.type === type && !n.is_group && !skip(n) && Math.abs(n.total) >= 0.005);
  const sp = (account: string, side: string) =>
    split.find((s) => s.account === account && s.side === side) ?? { parties: 0, amount: 0 };

  const cashRoot = byKey.get("cash")?.id;
  const cust = byKey.get("customers");
  const supp = byKey.get("suppliers");
  const isControl = (n: TreeNode) => n.id === cust?.id || n.id === supp?.id;

  const cashLines = leafLines("asset", (n) => !under(n.id, cashRoot)).map((n) => ({
    label: n.name,
    amount: n.total,
    account_id: n.id,
  }));
  const custDebit = sp("customers", "debit");
  const suppDebit = sp("suppliers", "debit");
  const recvLines: BsLine[] = [
    {
      label: "مستحق على العملاء",
      amount: round2(custDebit.amount),
      hint: `${custDebit.parties} عميل`,
    },
    {
      label: "دفعات مقدمة للموردين",
      amount: round2(suppDebit.amount),
      hint: `${suppDebit.parties} مورد`,
    },
    ...leafLines("asset", (n) => under(n.id, cashRoot) || isControl(n)).map((n) => ({
      label: n.name,
      amount: n.total,
      account_id: n.id,
    })),
  ].filter((l) => Math.abs(l.amount) >= 0.005);

  const custCredit = sp("customers", "credit");
  const suppCredit = sp("suppliers", "credit");
  const liabLines: BsLine[] = [
    {
      label: "مستحق للموردين",
      amount: round2(-suppCredit.amount),
      hint: `${suppCredit.parties} مورد`,
    },
    {
      label: "دفعات مقدمة من العملاء",
      amount: round2(-custCredit.amount),
      hint: `${custCredit.parties} عميل`,
    },
    ...leafLines("liability", isControl).map((n) => ({
      label: n.name,
      amount: -n.total,
      account_id: n.id,
    })),
  ].filter((l) => Math.abs(l.amount) >= 0.005);

  const profit = round2(
    -flat
      .filter((n) => !n.is_group && ["revenue", "cost", "expense"].includes(n.type))
      .reduce((s, n) => s + n.total, 0),
  );
  const eqLines: BsLine[] = [
    ...leafLines("equity", () => false).map((n) => ({
      label: n.name,
      amount: -n.total,
      account_id: n.id,
    })),
    { label: "أرباح الفترة (لم تُرحّل)", amount: profit },
  ].filter((l) => Math.abs(l.amount) >= 0.005);

  const sec = (title: string, lines: BsLine[]): BsSection => ({
    title,
    lines,
    total: round2(lines.reduce((s, l) => s + l.amount, 0)),
  });
  const assets = [
    sec("النقدية والبنوك", cashLines),
    sec("العملاء والمدينون والأصول الأخرى", recvLines),
  ];
  const liabilities = [sec("الالتزامات", liabLines)];
  const equity = sec("حقوق الملكية", eqLines);
  const totalAssets = round2(assets.reduce((s, x) => s + x.total, 0));
  const totalLiabilities = round2(liabilities.reduce((s, x) => s + x.total, 0));
  return {
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity: equity.total,
    balanced: Math.abs(totalAssets - totalLiabilities - equity.total) < 0.01,
  };
}

// ───────────── manual entries ─────────────

export type DraftLine = {
  account: string;
  debit: string;
  credit: string;
  party: string;
  memo: string;
};

export const emptyLine = (): DraftLine => ({
  account: "",
  debit: "",
  credit: "",
  party: "",
  memo: "",
});

const num = (s: string) => {
  const n = Number(String(s).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
};

export function draftTotals(lines: readonly DraftLine[]) {
  const debit = round2(lines.reduce((s, l) => s + (num(l.debit) || 0), 0));
  const credit = round2(lines.reduce((s, l) => s + (num(l.credit) || 0), 0));
  return { debit, credit, diff: round2(debit - credit) };
}

/** First thing wrong with a manual entry, in the words the form shows (null = ready to post). */
export function draftProblem(
  memo: string,
  date: string,
  lines: readonly DraftLine[],
  accounts: readonly Account[],
): string | null {
  if (!date) return "اختار تاريخ القيد";
  if (!memo.trim()) return "اكتب بيان القيد";
  const used = lines.filter((l) => l.account || l.debit || l.credit);
  if (used.length < 2) return "القيد محتاج سطرين على الأقل";
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const [i, l] of used.entries()) {
    const a = byId.get(l.account);
    if (!a) return `اختار الحساب في السطر ${i + 1}`;
    const d = l.debit ? num(l.debit) : 0;
    const c = l.credit ? num(l.credit) : 0;
    if (Number.isNaN(d) || Number.isNaN(c) || d < 0 || c < 0)
      return `المبلغ في السطر ${i + 1} مش رقم`;
    if (d > 0 && c > 0) return `السطر ${i + 1}: يا مدين يا دائن`;
    if (d === 0 && c === 0) return `اكتب المبلغ في السطر ${i + 1}`;
    if ((a.system_key === "customers" || a.system_key === "suppliers") && !l.party)
      return `اختار ${a.system_key === "customers" ? "العميل" : "المورد"} في السطر ${i + 1}`;
  }
  const t = draftTotals(used);
  if (t.diff !== 0) return `القيد مش متوازن: الفرق ${Math.abs(t.diff).toLocaleString("en-EG")}`;
  return null;
}

export function draftPayload(lines: readonly DraftLine[]) {
  return lines
    .filter((l) => l.account && (l.debit || l.credit))
    .map((l) => ({
      account: l.account,
      debit: num(l.debit) || 0,
      credit: num(l.credit) || 0,
      ...(l.party ? { party: l.party } : {}),
      ...(l.memo.trim() ? { memo: l.memo.trim() } : {}),
    }));
}

// ───────────── account ledger ─────────────

export type LedgerLine = {
  id: number;
  entry_id: string;
  ref: string;
  entry_date: string;
  source: string;
  entry_memo: string;
  memo: string;
  code: string;
  account_name: string;
  party_id: string | null;
  party_name: string | null;
  reservation_id: string | null;
  reservation_ref: string | null;
  document_ref: string | null;
  debit: number;
  credit: number;
  /** the line's own currency and amounts (debit/credit are in pounds when the report is «ALL») */
  currency?: string;
  fx_debit?: number;
  fx_credit?: number;
  fx_rate?: number | null;
  fx_currency?: string | null;
};

/** Running balance on the account's natural side. */
export function withRunning(type: string, opening: number, lines: readonly LedgerLine[]) {
  let bal = natural(type, opening);
  return lines.map((l) => {
    bal = round2(bal + natural(type, Number(l.debit) - Number(l.credit)));
    return { ...l, balance: bal };
  });
}

// ───────────── periods ─────────────

export function monthStart(today: string, back = 0): string {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - back;
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

export function monthEnd(firstDay: string): string {
  const y = Number(firstDay.slice(0, 4));
  const m = Number(firstDay.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${firstDay.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

export type Period = { key: string; label: string; from: string; to: string };

export function periods(today: string): Period[] {
  const y = today.slice(0, 4);
  const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const qStart = `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
  const prev = monthStart(today, 1);
  return [
    { key: "month", label: "الشهر ده", from: monthStart(today), to: today },
    { key: "prev", label: "الشهر اللي فات", from: prev, to: monthEnd(prev) },
    { key: "quarter", label: "الربع ده", from: qStart, to: today },
    { key: "year", label: "السنة دي", from: `${y}-01-01`, to: today },
    { key: "last12", label: "آخر 12 شهر", from: monthStart(today, 11), to: today },
  ];
}

export function monthLabel(first: string): string {
  return `${MONTHS_AR[Number(first.slice(5, 7)) - 1] ?? ""} ${first.slice(2, 4)}`;
}

// ───────────── booking profit ─────────────

export type ProfitRow = {
  reservation_id: string;
  ref: string;
  status: string;
  customer_id: string | null;
  customer_name: string | null;
  created_by_name: string | null;
  start_date: string | null;
  end_date: string | null;
  kinds: string[];
  currency: string;
  sell: number;
  cost: number;
  missing_cost: number;
  paid: number;
  supplier_paid: number;
  is_demo: boolean;
};

export const KIND_LABEL: Record<string, string> = {
  stay: "فندق",
  hotel: "فندق خارجي",
  transfer: "نقل",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرة",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلة يوم",
  service: "خدمة",
  other: "خدمة",
};

export const profitOf = (r: Pick<ProfitRow, "sell" | "cost">) =>
  round2(Number(r.sell) - Number(r.cost));
export const marginOf = (r: Pick<ProfitRow, "sell" | "cost">) =>
  Number(r.sell) ? round2((profitOf(r) / Number(r.sell)) * 100) : null;

export type ProfitGroupBy = "customer" | "employee" | "kind" | "month";

export type ProfitGroup = {
  key: string;
  label: string;
  count: number;
  sell: number;
  cost: number;
  profit: number;
  margin: number | null;
};

/** Profit grouped by customer / employee / service / month (one currency at a time). */
export function groupProfit(rows: readonly ProfitRow[], by: ProfitGroupBy): ProfitGroup[] {
  const m = new Map<string, ProfitGroup>();
  const add = (key: string, label: string, r: ProfitRow, share = 1) => {
    let g = m.get(key);
    if (!g) {
      g = { key, label, count: 0, sell: 0, cost: 0, profit: 0, margin: null };
      m.set(key, g);
    }
    g.count += share === 1 ? 1 : 0;
    g.sell = round2(g.sell + Number(r.sell) * share);
    g.cost = round2(g.cost + Number(r.cost) * share);
  };
  for (const r of rows) {
    if (by === "customer") add(r.customer_id ?? "-", r.customer_name ?? "—", r);
    else if (by === "employee") add(r.created_by_name ?? "-", r.created_by_name ?? "—", r);
    else if (by === "month") {
      const k = (r.start_date ?? "").slice(0, 7) || "-";
      add(k, k === "-" ? "—" : monthLabel(`${k}-01`), r);
    } else {
      const k = r.kinds[0] ?? "other";
      add(k, r.kinds.length > 1 ? "أكثر من خدمة" : (KIND_LABEL[k] ?? k), r);
    }
  }
  return [...m.values()]
    .map((g) => ({ ...g, profit: profitOf(g), margin: marginOf(g) }))
    .sort((a, b) => (by === "month" ? b.key.localeCompare(a.key) : b.profit - a.profit));
}

export function profitTotals(rows: readonly ProfitRow[]) {
  const sell = round2(rows.reduce((s, r) => s + Number(r.sell), 0));
  const cost = round2(rows.reduce((s, r) => s + Number(r.cost), 0));
  return {
    sell,
    cost,
    profit: round2(sell - cost),
    margin: sell ? round2(((sell - cost) / sell) * 100) : null,
  };
}

// ───────────── export ─────────────

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV with BOM so Excel opens Arabic correctly. */
export function toCsv(head: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}

export function downloadText(text: string, name: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ───────────── URL search params shared by the ledger pages ─────────────

export type LedgerSearch = {
  from?: string;
  to?: string;
  cur?: string;
  account?: string;
  party?: string;
};

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export function readLedgerSearch(s: Record<string, unknown>): LedgerSearch {
  return {
    ...(isDate(s["from"]) ? { from: s["from"] } : {}),
    ...(isDate(s["to"]) ? { to: s["to"] } : {}),
    ...(typeof s["cur"] === "string" && /^[A-Z]{3}$/.test(s["cur"]) ? { cur: s["cur"] } : {}),
    ...(isId(s["account"]) ? { account: s["account"] } : {}),
    ...(isId(s["party"]) ? { party: s["party"] } : {}),
  };
}

// ------------------------------------------------------------------ booking entries shown in two parts
// A booking's recognition entry holds two transactions (owner 2026-11-22, after an accountant read «الإجمالي 48,600»
// on a 24,600 booking as doubled): the sale (customers ↔ revenue) and the purchase (cost ↔ suppliers). The books stay
// as they are; the screen shows each part with its own total and the booking's profit under them.
type SplitLine = {
  code: string;
  debit: number;
  credit: number;
  base_debit: number;
  base_credit: number;
};
export type EntryPart<L extends SplitLine> = {
  key: "revenue" | "cost";
  title: string;
  lines: L[];
  debit: number;
  credit: number;
};

const isRevenueSide = (code: string) => code.startsWith("4") || code.startsWith("12");
const isCostSide = (code: string) => code.startsWith("5") || code.startsWith("21");

/** The sale and purchase parts of a booking entry, or null when it isn't one (then show it as one table). */
export function splitBookingEntry<L extends SplitLine>(
  lines: readonly L[],
  foreign = false,
): { parts: EntryPart<L>[]; profit: number } | null {
  if (!lines.length) return null;
  const dr = (l: L) => (foreign ? l.base_debit : l.debit);
  const cr = (l: L) => (foreign ? l.base_credit : l.credit);
  const rev = lines.filter((l) => isRevenueSide(l.code));
  const cost = lines.filter((l) => isCostSide(l.code));
  if (!rev.length || !cost.length || rev.length + cost.length !== lines.length) return null;
  const part = (key: "revenue" | "cost", title: string, ls: L[]): EntryPart<L> => ({
    key,
    title,
    lines: ls,
    debit: round2(ls.reduce((s, l) => s + dr(l), 0)),
    credit: round2(ls.reduce((s, l) => s + cr(l), 0)),
  });
  const parts = [
    part("revenue", "الإيراد (البيع للعميل)", rev),
    part("cost", "التكلفة (الشراء من المورد)", cost),
  ];
  // each part must balance on its own, otherwise the split would mislead
  if (parts.some((p) => Math.abs(p.debit - p.credit) > 0.01)) return null;
  const revenue = rev.filter((l) => l.code.startsWith("4")).reduce((s, l) => s + cr(l) - dr(l), 0);
  const costs = cost.filter((l) => l.code.startsWith("5")).reduce((s, l) => s + dr(l) - cr(l), 0);
  return { parts, profit: round2(revenue - costs) };
}
