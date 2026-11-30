// «طلبات التحويل» in the GM desk — pure helpers for the approvals page (owner 2026-11-30, reference screenshot).
// Read-only over `transfer_requests_list('all')`; the decision itself stays `transfer_request_decide`.
import type { TransferRequest } from "./api";

export type Status = "pending" | "approved" | "executed" | "rejected" | "cancelled";
export type StatusFilter = Status | "" | "approved_today" | "rejected_today";
export type SortKey = "ref" | "amount" | "payee" | "date";
export type Period = "" | "today" | "week" | "month" | "custom";

/** status words and tone — approval is NOT payment: approved = waiting for finance to transfer */
export const STATUS_LOOK: Record<
  string,
  { label: string; short: string; tone: "warn" | "act" | "good" | "bad" | "mute" }
> = {
  pending: { label: "بانتظار الموافقة", short: "بانتظار الموافقة", tone: "warn" },
  approved: { label: "معتمد — بانتظار التنفيذ المالي", short: "بانتظار التنفيذ", tone: "act" },
  executed: { label: "تم التحويل", short: "تم التحويل", tone: "good" },
  rejected: { label: "مرفوض", short: "مرفوض", tone: "bad" },
  cancelled: { label: "ملغي", short: "ملغي", tone: "mute" },
};

/** the calendar day (Cairo) of a timestamp, YYYY-MM-DD */
export function cairoDay(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export const payeeOf = (t: Pick<TransferRequest, "payee_name" | "party_name">) =>
  t.payee_name || t.party_name || "—";

const approvedOn = (t: TransferRequest, day: string) =>
  (t.status === "approved" || t.status === "executed") && cairoDay(t.decided_at) === day;
const rejectedOn = (t: TransferRequest, day: string) =>
  t.status === "rejected" && cairoDay(t.decided_at) === day;

/** the four cards: pending (count + amount per currency), approved today, rejected today */
export function kpis(rows: readonly TransferRequest[], today: string) {
  const pending = rows.filter((t) => t.status === "pending");
  const value: Record<string, number> = {};
  for (const t of pending) value[t.currency] = (value[t.currency] ?? 0) + Number(t.amount);
  return {
    pending: pending.length,
    value,
    approvedToday: rows.filter((t) => approvedOn(t, today)).length,
    rejectedToday: rows.filter((t) => rejectedOn(t, today)).length,
  };
}

export function periodRange(p: Period, today: string, custom: { from: string; to: string }) {
  if (!p) return null;
  if (p === "custom") return custom.from || custom.to ? custom : null;
  if (p === "today") return { from: today, to: today };
  const d = new Date(`${today}T00:00:00Z`);
  if (p === "week") d.setUTCDate(d.getUTCDate() - 6);
  else d.setUTCDate(1);
  return { from: d.toISOString().slice(0, 10), to: today };
}

export type Filters = {
  status: StatusFilter;
  department: string;
  period: Period;
  custom: { from: string; to: string };
};

export function filterRows(rows: readonly TransferRequest[], f: Filters, today: string) {
  const range = periodRange(f.period, today, f.custom);
  return rows.filter((t) => {
    if (f.status === "approved_today" ? !approvedOn(t, today) : false) return false;
    if (f.status === "rejected_today" ? !rejectedOn(t, today) : false) return false;
    if (
      f.status &&
      f.status !== "approved_today" &&
      f.status !== "rejected_today" &&
      t.status !== f.status
    )
      return false;
    if (f.department && (t.department || "") !== f.department) return false;
    if (range) {
      const day = cairoDay(t.created_at);
      if (range.from && day < range.from) return false;
      if (range.to && day > range.to) return false;
    }
    return true;
  });
}

export function sortRows(rows: readonly TransferRequest[], key: SortKey, dir: "asc" | "desc") {
  const s = dir === "asc" ? 1 : -1;
  const val = (t: TransferRequest): number | string =>
    key === "amount"
      ? Number(t.amount)
      : key === "payee"
        ? payeeOf(t)
        : key === "ref"
          ? t.ref
          : t.created_at;
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ar");
    return c * s;
  });
}

export function pageOf<T>(rows: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages };
}
