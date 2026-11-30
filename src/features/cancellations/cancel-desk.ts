// «الإلغاء» in the GM desk (`/gm-desk?tab=cancels`) in the look of «طلبات التحويل» (owner 2026-11-30): one list for
// the three things that wait there — a cancelled booking's money, rooms that did not check in, an early exit —
// plus the cancellations already closed. Read-only shaping; every decision stays with its own RPC.
import type { EarlyExitRequest, RoomNoShowRequest } from "@/features/manifest/api";
import { cairoDay } from "@/features/transfer-requests/approvals";
import type { Cancellation } from "./model";

export type CancelKind = "cancel" | "rooms" | "exit";
export const KIND_LABEL: Record<CancelKind, string> = {
  cancel: "إلغاء حجز",
  rooms: "غرف ما سكنتش",
  exit: "خروج مبكر",
};

export type CancelItem =
  | ({ kind: "cancel"; key: string } & Base & { c: Cancellation })
  | ({ kind: "rooms"; key: string } & Base & { c: RoomNoShowRequest })
  | ({ kind: "exit"; key: string } & Base & { c: EarlyExitRequest });

type Base = {
  reservation_id: string;
  ref: string;
  customer: string;
  title: string;
  /** what the customer had paid on it */
  paid: number;
  currency: string;
  /** when it was cancelled / asked */
  at: string;
  status: "pending" | "done";
  decided_at: string | null;
  way: "balance" | "refund" | null;
};

export function cancelItems(
  pending: {
    cancels?: Cancellation[] | undefined;
    rooms?: RoomNoShowRequest[] | undefined;
    early_exits?: EarlyExitRequest[] | undefined;
  },
  done: readonly Cancellation[] = [],
): CancelItem[] {
  const out: CancelItem[] = [];
  const seen = new Set<string>();
  const addCancel = (c: Cancellation) => {
    const key = `cancel:${c.reservation_id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      kind: "cancel",
      key,
      c,
      reservation_id: c.reservation_id,
      ref: c.ref,
      customer: c.customer ?? "—",
      title: c.title,
      paid: c.paid,
      currency: c.currency,
      at: c.at,
      status: c.status,
      decided_at: c.decided_at,
      way: c.way,
    });
  };
  for (const c of pending.cancels ?? []) addCancel(c);
  for (const c of done) addCancel(c);
  for (const c of pending.rooms ?? [])
    out.push({
      kind: "rooms",
      key: `rooms:${c.id}`,
      c,
      reservation_id: c.reservation_id,
      ref: c.ref,
      customer: c.customer ?? "—",
      title: c.hotel ?? "—",
      paid: c.paid,
      currency: c.currency,
      at: c.created_at,
      status: "pending",
      decided_at: null,
      way: null,
    });
  for (const c of pending.early_exits ?? [])
    out.push({
      kind: "exit",
      key: `exit:${c.id}`,
      c,
      reservation_id: c.reservation_id,
      ref: c.ref,
      customer: c.customer ?? "—",
      title: [c.hotel, c.room].filter(Boolean).join(" — ") || "—",
      paid: c.paid,
      currency: c.currency,
      // early exits carry no request time: they sort by the day the room was due to leave
      at: c.old_out,
      status: "pending",
      decided_at: null,
      way: null,
    });
  return out;
}

/** the four cards: waiting (count + customers' money on them per currency), closed today, refunds asked today */
export function cancelKpis(items: readonly CancelItem[], today: string) {
  const pending = items.filter((x) => x.status === "pending");
  const value: Record<string, number> = {};
  for (const x of pending) value[x.currency] = (value[x.currency] ?? 0) + x.paid;
  const closedToday = items.filter((x) => x.status === "done" && cairoDay(x.decided_at) === today);
  return {
    pending: pending.length,
    value,
    closedToday: closedToday.length,
    refundsToday: closedToday.filter((x) => x.way === "refund").length,
  };
}

export type CancelStatus = "pending" | "done" | "" | "closed_today" | "refund_today";
export type CancelPeriod = "" | "today" | "week" | "month" | "custom";
export type CancelFilters = {
  status: CancelStatus;
  kind: CancelKind | "";
  period: CancelPeriod;
  custom: { from: string; to: string };
  q: string;
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ً-ْ]/g, "")
    .trim();

export function periodRange(p: CancelPeriod, today: string, custom: { from: string; to: string }) {
  if (!p) return null;
  if (p === "custom") return custom.from || custom.to ? custom : null;
  if (p === "today") return { from: today, to: today };
  const d = new Date(`${today}T00:00:00Z`);
  if (p === "week") d.setUTCDate(d.getUTCDate() - 6);
  else d.setUTCDate(1);
  return { from: d.toISOString().slice(0, 10), to: today };
}

export function filterCancels(items: readonly CancelItem[], f: CancelFilters, today: string) {
  const range = periodRange(f.period, today, f.custom);
  const q = fold(f.q);
  return items.filter((x) => {
    if (f.status === "pending" && x.status !== "pending") return false;
    if (f.status === "done" && x.status !== "done") return false;
    if (f.status === "closed_today" && !(x.status === "done" && cairoDay(x.decided_at) === today))
      return false;
    if (
      f.status === "refund_today" &&
      !(x.status === "done" && x.way === "refund" && cairoDay(x.decided_at) === today)
    )
      return false;
    if (f.kind && x.kind !== f.kind) return false;
    if (range) {
      const day = x.at.length > 10 ? cairoDay(x.at) : x.at;
      if (range.from && day < range.from) return false;
      if (range.to && day > range.to) return false;
    }
    if (q && !fold(`${x.ref} ${x.customer} ${x.title}`).includes(q)) return false;
    return true;
  });
}

export type CancelSort = "ref" | "paid" | "customer" | "date";
export function sortCancels(items: readonly CancelItem[], key: CancelSort, dir: "asc" | "desc") {
  const s = dir === "asc" ? 1 : -1;
  const val = (x: CancelItem): number | string =>
    key === "paid" ? x.paid : key === "customer" ? x.customer : key === "ref" ? x.ref : x.at;
  return [...items].sort((a, b) => {
    const p = val(a);
    const q = val(b);
    const c =
      typeof p === "number" && typeof q === "number"
        ? p - q
        : String(p).localeCompare(String(q), "ar");
    return c * s;
  });
}
