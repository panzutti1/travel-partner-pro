// «المصروفات» page (owner 2026-12-05: «زي ما عملنا في التحويلات وإيصالات الصرف»): pure helpers over
// `expenses_overview` — filters, cards, sort. Nothing here writes money (new = `ExpenseDialog`, cancel = a reversal).
import type { Expense, Recurring } from "@/features/finance-controls/api";

export type ExpenseFilters = {
  q: string;
  account: string;
  center: string;
  cash: string;
  status: "" | "posted" | "reversed";
};
export const NO_EXPENSE_FILTERS: ExpenseFilters = {
  q: "",
  account: "",
  center: "",
  cash: "",
  status: "",
};
export const activeExpenseFilters = (f: ExpenseFilters) =>
  Object.values(f).filter((v) => String(v).trim() !== "").length;

const fold = (s: string | null | undefined) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .trim();

/** `cur` = "ALL" or one currency (the page's currency switch) */
export function applyExpenseFilters(
  list: readonly Expense[],
  f: ExpenseFilters,
  cur: string,
  accName: (id: string) => string,
) {
  const q = fold(f.q);
  return list.filter(
    (e) =>
      (cur === "ALL" || e.currency === cur) &&
      (!f.account || e.account_id === f.account) &&
      (!f.center || (f.center === "-" ? !e.cost_center_id : e.cost_center_id === f.center)) &&
      (!f.cash || e.cash_account_name === f.cash) &&
      (!f.status ||
        (f.status === "reversed" ? e.status === "reversed" : e.status !== "reversed")) &&
      (!q ||
        [
          e.ref,
          e.payee,
          e.notes,
          e.request_text,
          e.request_ref,
          e.created_by_name,
          accName(e.account_id),
          String(e.amount),
        ].some((v) => fold(v).includes(q))),
  );
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function expenseKpis(list: readonly Expense[]) {
  const live = list.filter((e) => e.status !== "reversed");
  const total: Record<string, number> = {};
  const byAcc = new Map<string, number>();
  for (const e of live) {
    total[e.currency] = r2((total[e.currency] ?? 0) + e.amount);
    if (e.currency === "EGP")
      byAcc.set(e.account_id, r2((byAcc.get(e.account_id) ?? 0) + e.amount));
  }
  const top = [...byAcc.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  return {
    total,
    count: live.length,
    cancelled: list.length - live.length,
    top: top ? { account: top[0], amount: top[1] } : null,
  };
}

/** fixed monthly expenses still to pay this month (active and due) */
export function dueRecurring(list: readonly Recurring[]) {
  const due = list.filter((r) => r.is_active && r.due);
  const total: Record<string, number> = {};
  for (const r of due) total[r.currency] = r2((total[r.currency] ?? 0) + r.amount);
  return { count: due.length, total, items: due };
}

export type ExpenseSort = { key: "date" | "amount" | "ref"; dir: "asc" | "desc" };
export function sortExpenses(list: readonly Expense[], s: ExpenseSort) {
  const k = s.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const d =
      s.key === "amount"
        ? a.amount - b.amount
        : s.key === "ref"
          ? a.ref.localeCompare(b.ref, "en", { numeric: true })
          : a.doc_date.localeCompare(b.doc_date) ||
            a.ref.localeCompare(b.ref, "en", { numeric: true });
    return d * k;
  });
}

export const expenseWhy = (e: Pick<Expense, "notes" | "request_text">) =>
  e.notes || e.request_text || "—";
