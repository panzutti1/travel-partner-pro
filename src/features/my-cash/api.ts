// «خزنتي» (owner 2026-12-02): the employee the general manager made responsible for a cashbox / bank account sees only
// that account — balance, movements, the money coming in — and confirms that money. Reads: my_cash_accounts,
// my_cash_movements, my_cash_checks (each refuses an account that isn't his). Answers: transfer_verify (the server lets
// only him or the general manager confirm on such an account).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

export type MyAccount = {
  id: string;
  code: string;
  name: string;
  kind: string;
  currency: string;
  bank_name: string | null;
  account_number: string | null;
  iban: string | null;
  holder_name: string | null;
  is_active: boolean;
  balance: number;
  inflow: number;
  outflow: number;
  last_movement: string | null;
  pending_amount: number;
  pending_count: number;
};

export type MyMovement = {
  id: string;
  movement_date: string;
  document_id: string;
  ref: string;
  kind: string;
  party_name: string | null;
  description: string;
  direction: number;
  amount: number;
  balance: number;
  created_at: string;
  total_count: number;
};

export type MyCheck = {
  document_id: string;
  ref: string;
  doc_date: string;
  amount: number;
  currency: string;
  method: string | null;
  transfer_ref: string | null;
  recorded_by: string | null;
  recorded_at: string;
  booking_ref: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  hotel_name: string | null;
  status: "pending" | "confirmed" | "rejected";
  reviewed_by: string | null;
  reviewed_at: string | null;
  note: string | null;
};

const rpc = (name: string, args?: Record<string, unknown>) =>
  supabase.rpc(name as never, args as never) as unknown as Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;

function fail(e: { message: string }, fallback: string): never {
  throw new Error(dbErrorMessage(e as never, fallback));
}

const num = (v: unknown) => Number(v ?? 0);

export const myAccountsQuery = queryOptions({
  queryKey: ["my-cash", "accounts"] as const,
  queryFn: async () => {
    const r = await rpc("my_cash_accounts");
    if (r.error) fail(r.error, "تعذر تحميل حساباتك.");
    return ((r.data as MyAccount[] | null) ?? []).map((a) => ({
      ...a,
      balance: num(a.balance),
      inflow: num(a.inflow),
      outflow: num(a.outflow),
      pending_amount: num(a.pending_amount),
      pending_count: num(a.pending_count),
    }));
  },
  staleTime: 60_000,
});

export function myMovementsQuery(account: string, page: number) {
  return queryOptions({
    queryKey: ["my-cash", "movements", account, page] as const,
    queryFn: async () => {
      const r = await rpc("my_cash_movements", { _account: account, _limit: 50, _offset: page * 50 });
      if (r.error) fail(r.error, "تعذر تحميل الحركات.");
      return ((r.data as MyMovement[] | null) ?? []).map((m) => ({
        ...m,
        amount: num(m.amount),
        balance: num(m.balance),
        total_count: num(m.total_count),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export function myChecksQuery(account: string, status: string) {
  return queryOptions({
    queryKey: ["my-cash", "checks", account, status] as const,
    queryFn: async () => {
      const r = await rpc("my_cash_checks", { _account: account, _status: status || null });
      if (r.error) fail(r.error, "تعذر تحميل الفلوس الداخلة.");
      return ((r.data as MyCheck[] | null) ?? []).map((c) => ({ ...c, amount: num(c.amount) }));
    },
    placeholderData: (prev) => prev,
  });
}

export async function confirmMoney(doc: string, received: boolean, note: string) {
  const r = await rpc("transfer_verify", { _doc: doc, _received: received, _note: note });
  if (r.error) fail(r.error, "تعذر حفظ التأكيد.");
}

/** Which accounts have a responsible employee (finance / GM screens mark their transfers). */
export const custodiansQuery = queryOptions({
  queryKey: ["my-cash", "custodians"] as const,
  queryFn: async () => {
    const r = await rpc("cash_account_custodians");
    if (r.error) return [] as { account_id: string; account_name: string; custodian_id: string; custodian_name: string }[];
    return (r.data as { account_id: string; account_name: string; custodian_id: string; custodian_name: string }[]) ?? [];
  },
  staleTime: 5 * 60_000,
});

/** Pure: what the custodian may answer. */
export function canAnswer(c: Pick<MyCheck, "status">) {
  return c.status === "pending";
}

export function fmt(n: number, cur: string) {
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${cur}`;
}
