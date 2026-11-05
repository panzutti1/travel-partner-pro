// «الموازنات»: pure helpers (no React, no Supabase). Amounts are in pounds; for revenue a bigger number is more
// income, for cost / expense a bigger number is more spending.

export type BudgetType = "revenue" | "cost" | "expense";
export type BudgetAccount = {
  id: string;
  code: string;
  name: string;
  type: BudgetType;
  is_active: boolean;
  budget: number[];
  actual: number[];
  last_year: number[];
};
export type BudgetEvent = {
  event: "saved" | "approved" | "reopened";
  total: number;
  note: string;
  at: string;
  by: string | null;
};
export type Budget = {
  year: number;
  exists: boolean;
  status: "draft" | "approved";
  notes: string;
  approved_at: string | null;
  approved_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  can_edit: boolean;
  can_approve: boolean;
  today: string;
  accounts: BudgetAccount[];
  events: BudgetEvent[];
};

export const MONTHS = [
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
export const TYPE_LABEL: Record<BudgetType, string> = {
  revenue: "الإيرادات",
  cost: "تكلفة الخدمات",
  expense: "المصروفات",
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: readonly number[], upTo = 12) =>
  r2(xs.slice(0, upTo).reduce((a, b) => a + (b || 0), 0));

/** How many months of `year` are behind us (12 for a past year, 0 for a future one). */
export function monthsPassed(year: number, today: string): number {
  const y = Number(today.slice(0, 4));
  if (year < y) return 12;
  if (year > y) return 0;
  return Number(today.slice(5, 7));
}

/** A year's amount spread evenly over 12 months (cents left over go to December). */
export function spread(total: number): number[] {
  const each = Math.floor((total / 12) * 100) / 100;
  const out = Array.from({ length: 12 }, () => each);
  out[11] = r2(total - each * 11);
  return out;
}

/** Last year's actual month by month, grown by pct % (rounded to whole pounds). */
export function grow(last: readonly number[], pct: number): number[] {
  return last.map((v) => Math.max(0, Math.round((v || 0) * (1 + pct / 100))));
}

/** Good when positive: more income than planned, or less spending than planned. */
export function variance(type: BudgetType, budget: number, actual: number): number {
  return r2(type === "revenue" ? actual - budget : budget - actual);
}

/** Over budget (spending) or short (income) — shown in red. */
export function isBad(type: BudgetType, budget: number, actual: number): boolean {
  if (type === "revenue") return budget > 0 && actual < budget;
  return actual > budget && (budget > 0 || actual > 0);
}

/** Budget, actual and variance of one account up to `upTo` months, and for the year. */
export function rowFigures(a: Pick<BudgetAccount, "type" | "budget" | "actual">, upTo: number) {
  const b = sum(a.budget, upTo);
  const act = sum(a.actual, upTo);
  return {
    budget: b,
    actual: act,
    variance: variance(a.type, b, act),
    year: sum(a.budget),
    bad: isBad(a.type, b, act),
  };
}

/** Totals per type and the net profit (revenue − cost − expense), planned and actual. */
export function totals(accounts: readonly BudgetAccount[], upTo: number) {
  const t = {
    revenue: { budget: 0, actual: 0 },
    cost: { budget: 0, actual: 0 },
    expense: { budget: 0, actual: 0 },
  };
  for (const a of accounts) {
    t[a.type].budget += sum(a.budget, upTo);
    t[a.type].actual += sum(a.actual, upTo);
  }
  const net = {
    budget: r2(t.revenue.budget - t.cost.budget - t.expense.budget),
    actual: r2(t.revenue.actual - t.cost.actual - t.expense.actual),
  };
  for (const k of ["revenue", "cost", "expense"] as const) {
    t[k].budget = r2(t[k].budget);
    t[k].actual = r2(t[k].actual);
  }
  return { ...t, net };
}

/** Rows whose 12 months changed against what was loaded — only these are sent. */
export function changedRows(original: readonly BudgetAccount[], edited: Record<string, number[]>) {
  return Object.entries(edited)
    .filter(([id, months]) => {
      const o = original.find((a) => a.id === id);
      return !o || months.some((v, i) => r2(v || 0) !== r2(o.budget[i] || 0));
    })
    .map(([account, months]) => ({ account, months: months.map((v) => r2(Math.max(0, v || 0))) }));
}
