// «تأكيد التحويلات» in the look of «طلبات التحويل» (owner 2026-11-30): pure helpers — one item per bank transfer
// (a transfer that paid several bookings is saved as one receipt per booking with the same number: one item, one
// answer), the four cards, filters and sorting. Data: `transfer_checks(status, q)`; answers: `transfer_verify`.
import { fold } from "@/features/new-booking/hotel-search";
import { cairoDay, periodRange, type Period } from "@/features/transfer-requests/approvals";
import type { TransferCheck } from "@/features/hotel-bookings/api";

export type CheckStatus = "pending" | "confirmed" | "rejected";
export type CheckFilter = CheckStatus | "" | "confirmed_today" | "rejected_today";
export type CheckSort = "ref" | "amount" | "customer" | "date";

export const CHECK_LOOK: Record<
  CheckStatus,
  { label: string; short: string; tone: "warn" | "good" | "bad" }
> = {
  pending: { label: "بانتظار التأكيد", short: "بانتظار التأكيد", tone: "warn" },
  confirmed: { label: "وصل — اتأكد", short: "وصل", tone: "good" },
  rejected: { label: "لم يصل — اتلغى المبلغ", short: "لم يصل", tone: "bad" },
};

export type CheckItem = {
  /** the first receipt's document id (stable key) */
  key: string;
  rows: TransferCheck[];
  status: CheckStatus;
  amount: number;
  currency: string;
  transfer_ref: string;
  method: string;
  account: string;
  bank: string;
  account_number: string;
  customer: string;
  phone: string;
  /** the bookings it paid (none = a deposit to the customer's balance) */
  bookings: { id: string; ref: string; hotel: string; amount: number; service: boolean }[];
  doc_date: string;
  recorded_at: string;
  recorded_by: string;
  reviewed_at: string;
  reviewed_by: string;
  note: string;
  reversal_ref: string;
};

const asStatus = (s: string): CheckStatus =>
  s === "confirmed" || s === "rejected" ? s : "pending";

/** one item per transfer: same transfer number + account + day + customer + status = the same bank line */
export function checkItems(rows: readonly TransferCheck[]): CheckItem[] {
  const groups: TransferCheck[][] = [];
  const at = new Map<string, TransferCheck[]>();
  for (const t of rows) {
    const ref = (t.transfer_ref ?? "").trim();
    if (!ref || !t.reservation_id) {
      groups.push([t]);
      continue;
    }
    const k = [ref, t.account_name, t.doc_date, t.customer_name, t.status].join("|");
    const g = at.get(k);
    if (g) g.push(t);
    else {
      const n = [t];
      at.set(k, n);
      groups.push(n);
    }
  }
  return groups.map((g) => {
    const t = g[0]!;
    return {
      key: t.document_id,
      rows: g,
      status: asStatus(t.status),
      amount: g.reduce((s, r) => s + Number(r.amount), 0),
      currency: t.currency,
      transfer_ref: (t.transfer_ref ?? "").trim(),
      method: t.method ?? "",
      account: t.account_name ?? "",
      bank: t.bank_name ?? "",
      account_number: t.account_number ?? "",
      customer: t.customer_name ?? "",
      phone: t.customer_phone ?? "",
      bookings: g
        .filter((r) => r.reservation_id)
        .map((r) => ({
          id: r.reservation_id,
          ref: r.booking_ref ?? "",
          hotel: r.hotel_name ?? "",
          amount: Number(r.amount),
          service: Boolean(r.check_in && r.check_in === r.check_out),
        })),
      doc_date: t.doc_date ?? "",
      recorded_at: t.recorded_at ?? "",
      recorded_by: t.recorded_by ?? "",
      reviewed_at: t.reviewed_at ?? "",
      reviewed_by: t.reviewed_by ?? "",
      note: t.note ?? "",
      reversal_ref: t.reversal_ref ?? "",
    };
  });
}

const reviewedOn = (x: CheckItem, s: CheckStatus, day: string) =>
  x.status === s && !!x.reviewed_at && cairoDay(x.reviewed_at) === day;

/** the four cards: waiting count, waiting money per currency, confirmed / not arrived today (Cairo) */
export function checkKpis(items: readonly CheckItem[], today: string) {
  const value: Record<string, number> = {};
  let pending = 0;
  for (const x of items)
    if (x.status === "pending") {
      pending++;
      value[x.currency] = (value[x.currency] ?? 0) + x.amount;
    }
  return {
    pending,
    value,
    confirmedToday: items.filter((x) => reviewedOn(x, "confirmed", today)).length,
    rejectedToday: items.filter((x) => reviewedOn(x, "rejected", today)).length,
  };
}

export type CheckFilters = {
  status: CheckFilter;
  account: string;
  period: Period;
  custom: { from: string; to: string };
  q: string;
};

/** one entry of the accounts rail (owner 2026-12-05: «البنوك والخزن اللي عندنا على الشمال، يدوس عليها فلتر») */
export type RailAccount = {
  name: string;
  kind: "bank" | "wallet" | "cashbox";
  /** transfers still waiting for an answer on it */
  pending: number;
  /** their money, per currency */
  value: Record<string, number>;
};

const KIND_ORDER = { bank: 0, wallet: 1, cashbox: 2 } as const;

/**
 * Every active bank and wallet we have (internal NET-… accounts left out), plus any other account a transfer
 * landed on (a cashbox only shows when something is there — cash is confirmed from «الخزنة», not here).
 * Banks first, then wallets, then cashboxes; the busiest first inside each.
 */
export function accountRail(
  accounts: readonly { code: string; name: string; kind: string }[],
  items: readonly CheckItem[],
): RailAccount[] {
  const by = new Map<string, RailAccount>();
  const kindOf = (k: string): RailAccount["kind"] =>
    k === "wallet" ? "wallet" : k === "cashbox" ? "cashbox" : "bank";
  for (const a of accounts)
    if (!a.code.startsWith("NET-") && !a.code.startsWith("PL-") && a.kind !== "cashbox")
      by.set(a.name, { name: a.name, kind: kindOf(a.kind), pending: 0, value: {} });
  const known = new Map(accounts.map((a) => [a.name, kindOf(a.kind)]));
  for (const x of items) {
    if (!x.account) continue;
    let r = by.get(x.account);
    if (!r) {
      r = { name: x.account, kind: known.get(x.account) ?? "bank", pending: 0, value: {} };
      by.set(x.account, r);
    }
    if (x.status === "pending") {
      r.pending++;
      r.value[x.currency] = (r.value[x.currency] ?? 0) + x.amount;
    }
  }
  return [...by.values()].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.pending - a.pending ||
      a.name.localeCompare(b.name, "ar"),
  );
}

export const accountsOf = (items: readonly CheckItem[]) =>
  [...new Set(items.map((x) => x.account).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "ar"),
  );

export function filterChecks(
  items: readonly CheckItem[],
  f: CheckFilters,
  today: string,
): CheckItem[] {
  const range = periodRange(f.period, today, f.custom);
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return items.filter((x) => {
    if (f.status === "confirmed_today" && !reviewedOn(x, "confirmed", today)) return false;
    if (f.status === "rejected_today" && !reviewedOn(x, "rejected", today)) return false;
    if (
      (f.status === "pending" || f.status === "confirmed" || f.status === "rejected") &&
      x.status !== f.status
    )
      return false;
    if (f.account && x.account !== f.account) return false;
    if (range && (x.doc_date < range.from || x.doc_date > range.to)) return false;
    if (words.length) {
      const hay = fold(
        [
          x.transfer_ref,
          x.customer,
          x.phone,
          x.account,
          x.bank,
          String(x.amount),
          ...x.bookings.flatMap((b) => [b.ref, b.hotel]),
          ...x.rows.map((r) => r.ref ?? ""),
        ].join(" "),
      );
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function sortChecks(
  items: readonly CheckItem[],
  key: CheckSort,
  dir: "asc" | "desc",
): CheckItem[] {
  const sign = dir === "asc" ? 1 : -1;
  const val = (x: CheckItem): string | number =>
    key === "amount"
      ? x.amount
      : key === "customer"
        ? x.customer
        : key === "ref"
          ? x.transfer_ref
          : `${x.doc_date}|${x.recorded_at}`;
  return [...items].sort((a, b) => {
    const p = val(a);
    const q = val(b);
    const c =
      typeof p === "number" && typeof q === "number"
        ? p - q
        : String(p).localeCompare(String(q), "ar");
    return c * sign;
  });
}

/** «12,000 EGP + 300 USD» of the items given */
export function totalsBy(items: readonly CheckItem[]): Record<string, number> {
  const by: Record<string, number> = {};
  for (const x of items) by[x.currency] = (by[x.currency] ?? 0) + x.amount;
  return by;
}
