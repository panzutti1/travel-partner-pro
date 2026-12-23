// Our money with a supplier (owner 2026-11-17), in two pools kept apart:
// - «رصيد» (balance): transferred to spend on our bookings (transfer request `supplier_balance`), plus any
//   payment left over (released by a cancellation, paid twice…);
// - «تأمين» (insurance): a guarantee, used only when someone chooses to.
// Finance / GM (`supplier_payments.create`) deduct all, part or none of a pool from what we owe on a
// booking (`supplier_pool_apply`) or record it coming back (`supplier_pool_back`). Server: ops_private.sup_pools.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

export type Pool = "balance" | "insurance";
export const POOL_WORD: Record<Pool, { title: string; the: string; request: string }> = {
  balance: { title: "رصيدنا عند المورد", the: "الرصيد", request: "اطلب تحويل رصيد" },
  insurance: { title: "التأمين عند المورد", the: "التأمين", request: "اطلب تحويل تأمين" },
};
/** per currency */
export type Pools = Record<string, { balance: number; insurance: number }>;

function fail(e: { message?: string } | null, fallback: string): never {
  const m = e?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(m) ? m : dbErrorMessage(e, fallback));
}

export async function applyPool(a: {
  key: string;
  party: string;
  currency: string;
  pool: Pool;
  /** a booking, or `account: true` = opening balance / additions not on a booking (insurance only) */
  items: (
    | { reservation: string; amount: number }
    | { account: true; amount: number }
    // insurance only: one amount, the server spreads it (account dues, then bookings earliest first;
    // what we don't owe him becomes balance)
    | { auto: true; amount: number }
  )[];
  reason: string;
}) {
  const r = await supabase.rpc("supplier_pool_apply", {
    _key: a.key,
    _party: a.party,
    _currency: a.currency,
    _pool: a.pool,
    _items: a.items,
    _reason: a.reason,
  });
  if (r.error) fail(r.error, "تعذر الخصم");
  return r.data as {
    amount: number;
    replayed: boolean;
    items?: { amount: number; balance?: boolean }[];
  };
}

export async function poolBack(a: {
  key: string;
  party: string;
  pool: Pool;
  account: string;
  method: string;
  amount: number;
  date: string;
  transferRef: string;
  reason: string;
}) {
  const r = await supabase.rpc("supplier_pool_back", {
    _key: a.key,
    _party: a.party,
    _pool: a.pool,
    _account: a.account,
    _method: a.method,
    _amount: a.amount,
    _date: a.date,
    _transfer_ref: a.transferRef,
    _reason: a.reason,
  });
  if (r.error) fail(r.error, "تعذر الحفظ");
}

/** «حوّل بين الرصيد والتأمين» (owner 2026-12-23): the money stays with him, only its pool changes. */
export async function movePool(a: {
  key: string;
  party: string;
  currency: string;
  from: Pool;
  amount: number;
  reason: string;
}) {
  const r = await supabase.rpc("supplier_pool_move", {
    _key: a.key,
    _party: a.party,
    _currency: a.currency,
    _from: a.from,
    _amount: a.amount,
    _reason: a.reason,
  });
  if (r.error) fail(r.error, "تعذر التحويل");
}

/** Both pools after moving `amount` out of `from` — null when the amount can't be moved. */
export function afterMove(
  pools: { balance: number; insurance: number },
  from: Pool,
  amount: number,
): { balance: number; insurance: number } | null {
  if (!(amount > 0) || amount > pools[from] + 0.001) return null;
  const r = (n: number) => Math.round(n * 100) / 100;
  return from === "balance"
    ? { balance: r(pools.balance - amount), insurance: r(pools.insurance + amount) }
    : { balance: r(pools.balance + amount), insurance: r(pools.insurance - amount) };
}

/** Pools of many suppliers (empty for users who may not see them). */
export function supplierPoolsQuery(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return queryOptions({
    queryKey: ["suppliers", "pools", sorted] as const,
    queryFn: async () => {
      const r = await supabase.rpc("supplier_pools", { _parties: sorted });
      if (r.error) fail(r.error, "تعذر تحميل أرصدة الموردين.");
      return (r.data ?? {}) as Record<string, Pools>;
    },
    enabled: sorted.length > 0,
    staleTime: 30_000,
  });
}

/** Spread `available` over bookings oldest first, never above what is owed on each. */
export function fillOldest(
  available: number,
  rows: { reservation_id: string; remaining: number }[],
): Record<string, string> {
  let left = Math.round(available * 100) / 100;
  const out: Record<string, string> = {};
  for (const x of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(x.remaining));
    if (take <= 0) continue;
    out[x.reservation_id] = String(Math.round(take * 100) / 100);
    left = Math.round((left - take) * 100) / 100;
  }
  return out;
}
