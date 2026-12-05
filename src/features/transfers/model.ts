// «التحويلات» (owner 2026-12-05: «زي ما عملنا آخر فترة في تطوير الـ UI / UX»): pure helpers of the transfer officer's
// desk. Read-only over `transfer_requests_list` (urgent / refunds / all); paying stays `ExecuteDialog`, refunds `RefundDialog`.
import type { TransferRequest } from "@/features/transfer-requests/api";
import { cairoDay, payeeOf } from "@/features/transfer-requests/approvals";

export type Tab = "todo" | "refunds" | "done";
export const TABS: Record<Tab, string> = {
  todo: "للتحويل",
  refunds: "مستحق على الموردين",
  done: "اتحولت",
};

/** what a refund row is worth (the server's «available» on a cancelled booking's deposit) */
export const dueBack = (t: Pick<TransferRequest, "refund_due" | "available" | "amount">) =>
  t.refund_due && t.available !== null ? Number(t.available) : Number(t.amount);

const add = (m: Record<string, number>, c: string, v: number) => {
  m[c] = Math.round(((m[c] ?? 0) + v) * 100) / 100;
};

/** the four cards */
export function transferKpis(
  todo: readonly TransferRequest[],
  refunds: readonly TransferRequest[],
  all: readonly TransferRequest[],
  today: string,
) {
  const value: Record<string, number> = {};
  for (const t of todo) add(value, t.currency, Number(t.amount));
  const doneToday = all.filter((t) => t.status === "executed" && cairoDay(t.executed_at) === today);
  const todayValue: Record<string, number> = {};
  for (const t of doneToday) add(todayValue, t.currency, Number(t.amount));
  const back: Record<string, number> = {};
  for (const t of refunds) add(back, t.currency, dueBack(t));
  return {
    todo: todo.length,
    value,
    doneToday: doneToday.length,
    todayValue,
    refunds: refunds.length,
    back,
  };
}

export type TransferFilters = {
  purpose: string;
  source: string;
  from: string;
  to: string;
  late: boolean;
};
export const NO_TRANSFER_FILTERS: TransferFilters = {
  purpose: "",
  source: "",
  from: "",
  to: "",
  late: false,
};
export const activeTransferFilters = (f: TransferFilters) =>
  [f.purpose, f.source, f.from, f.to].filter(Boolean).length + (f.late ? 1 : 0);

/** the account the money leaves: the one the GM approved, else the one asked for, else «البنك» */
export const sourceOf = (
  t: Pick<TransferRequest, "approved_account_name" | "source_account_name">,
) => t.approved_account_name || t.source_account_name || "البنك";

/** the day a row belongs to: paid day on «اتحولت», else the request day */
export const dayOf = (t: Pick<TransferRequest, "status" | "executed_at" | "created_at">) =>
  cairoDay(t.status === "executed" && t.executed_at ? t.executed_at : t.created_at);

export function filterTransfers(
  rows: readonly TransferRequest[],
  f: TransferFilters,
  payBy: Map<string, string> | undefined,
  today: string,
) {
  return rows.filter((t) => {
    if (f.purpose && t.purpose !== f.purpose) return false;
    if (f.source && sourceOf(t) !== f.source) return false;
    const d = dayOf(t);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.late) {
      const by = payBy?.get(t.id);
      if (!by || by >= today) return false;
    }
    return true;
  });
}

export type TransferSort = {
  key: "date" | "amount" | "ref" | "payee" | "payBy";
  dir: "asc" | "desc";
};
export function sortTransfers(
  rows: readonly TransferRequest[],
  s: TransferSort,
  payBy: Map<string, string> | undefined,
) {
  const k = s.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    let d = 0;
    if (s.key === "amount") d = Number(a.amount) - Number(b.amount);
    else if (s.key === "ref") d = a.ref.localeCompare(b.ref, "en", { numeric: true });
    else if (s.key === "payee") d = payeeOf(a).localeCompare(payeeOf(b), "ar");
    else if (s.key === "payBy") {
      // no deadline goes last whatever the direction
      const x = payBy?.get(a.id) ?? "";
      const y = payBy?.get(b.id) ?? "";
      if (!x || !y) return x ? -1 : y ? 1 : 0;
      d = x.localeCompare(y);
    } else
      d = dayOf(a).localeCompare(dayOf(b)) || a.ref.localeCompare(b.ref, "en", { numeric: true });
    return d * k;
  });
}

/** the row's state on this page */
export function transferState(t: Pick<TransferRequest, "status" | "refund_due">): {
  label: string;
  short: string;
  tone: "ok" | "wait" | "bad";
} {
  if (t.refund_due) return { label: "مستحق يرجع", short: "مستحق يرجع", tone: "bad" };
  if (t.status === "executed") return { label: "تم التحويل", short: "تم التحويل", tone: "ok" };
  if (t.status === "approved")
    return { label: "معتمد — مستني التحويل", short: "مستني التحويل", tone: "wait" };
  const w =
    t.status === "rejected" ? "مرفوض" : t.status === "cancelled" ? "ملغي" : "مستني الموافقة";
  return { label: w, short: w, tone: "bad" };
}
