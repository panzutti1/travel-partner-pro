// The numbers on top of a customer's / supplier's page (owner 2026-11-20: «koll al 2rkam … ashofhaa 2wal ma
// afta7»): derived from the profile already loaded, plus `party_volume` (rooms / room-nights / people).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CustomerProfile } from "./model";

export type Volume = { rooms: number; room_nights: number; persons: number };
export type Money = Record<string, number>;

export function volumeQuery(party: string, side: "customer" | "supplier") {
  return queryOptions({
    queryKey: ["hb", "party-volume", side, party],
    queryFn: async (): Promise<Volume> => {
      const r = await supabase.rpc("party_volume", { _party: party, _side: side });
      if (r.error) throw new Error(r.error.message);
      const v = (r.data ?? {}) as Partial<Volume>;
      return {
        rooms: Number(v.rooms ?? 0),
        room_nights: Number(v.room_nights ?? 0),
        persons: Number(v.persons ?? 0),
      };
    },
  });
}

const add = (m: Money, cur: string, v: number) => {
  if (!v) return;
  m[cur] = Math.round(((m[cur] ?? 0) + v) * 100) / 100;
};
export const asList = (m: Money) => Object.entries(m).map(([currency, v]) => ({ currency, v }));

/** The next arrival among live bookings (start after today), or null. */
export function nextStart(
  rows: readonly { start: string | null; cancelled: boolean }[],
  today: string,
): string | null {
  return (
    rows
      .filter((b) => !b.cancelled && b.start && b.start > today)
      .map((b) => b.start!)
      .sort()[0] ?? null
  );
}

export function customerSummary(p: CustomerProfile, today: string) {
  const overdue: Money = {};
  const avgSum: Money = {};
  const avgN: Record<string, number> = {};
  for (const b of p.bookings) {
    if (b.cancelled) continue;
    if (Number(b.owes) > 0 && b.due_date && b.due_date < today)
      add(overdue, b.currency, Number(b.owes));
    add(avgSum, b.currency, Number(b.due));
    avgN[b.currency] = (avgN[b.currency] ?? 0) + 1;
  }
  const average: Money = {};
  for (const [c, v] of Object.entries(avgSum))
    average[c] = Math.round((v / (avgN[c] || 1)) * 100) / 100;
  const pending: Money = {};
  const refunded: Money = {};
  for (const m of p.payments) {
    if (m.status !== "posted") continue;
    if (m.kind === "customer_refund") add(refunded, m.currency, Number(m.amount));
    else if (m.check === "pending") add(pending, m.currency, Number(m.amount));
  }
  return {
    overdue,
    average,
    pending,
    refunded,
    next: nextStart(p.bookings, today),
    overdueCount: p.bookings.filter(
      (b) => !b.cancelled && Number(b.owes) > 0 && b.due_date && b.due_date < today,
    ).length,
  };
}

/**
 * «عليه بعد خصم رصيده» (owner 2026-11-22: a customer with money on his account and bookings still owing read as
 * owing the full amount): per currency, what he owes on bookings, his balance not spent yet, and what is left
 * after the balance — only for currencies where both exist.
 */
export function owesAfterBalance(
  owes: readonly { currency: string; v: number }[],
  balances: readonly { currency: string; balance: number }[],
): { currency: string; owes: number; balance: number; after: number; left: number }[] {
  return owes
    .map((o) => {
      const balance = Number(balances.find((b) => b.currency === o.currency)?.balance ?? 0);
      const owed = Number(o.v);
      const used = Math.min(balance, owed);
      return {
        currency: o.currency,
        owes: owed,
        balance,
        after: Math.round((owed - used) * 100) / 100,
        left: Math.round((balance - used) * 100) / 100,
      };
    })
    .filter((x) => x.balance > 0.005 && x.owes > 0.005);
}

/** how a balance would spread over open bookings, oldest service first (preview of `customer_balance_apply`) */
export function spreadBalance(
  amount: number,
  bookings: readonly { reservation_id: string; owes: number }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.round(amount * 100) / 100;
  for (const b of bookings) {
    if (left <= 0.005) break;
    const take = Math.min(left, Number(b.owes));
    if (take <= 0) continue;
    out[b.reservation_id] = Math.round(take * 100) / 100;
    left = Math.round((left - take) * 100) / 100;
  }
  return out;
}
