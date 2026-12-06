import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Json } from "@/integrations/supabase/types";
import { readCancellation, type Cancellation, type CancelWay } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

/** Under ["hb"] so every booking change refreshes it. */
export const cancelKeys = {
  all: ["hb", "cancellations"] as const,
  list: (status: "pending" | "done") => ["hb", "cancellations", status] as const,
  payee: (id: string) => ["hb", "cancellations", "payee", id] as const,
};

export function cancellationsQuery(status: "pending" | "done") {
  return queryOptions({
    queryKey: cancelKeys.list(status),
    queryFn: async (): Promise<Cancellation[]> => {
      const r = await supabase.rpc("cancellations_list", {
        _status: status === "done" ? "done" : "",
      });
      if (r.error) fail(r.error, "تعذر تحميل الإلغاءات.");
      return ((r.data ?? []) as Record<string, unknown>[]).map(readCancellation);
    },
    staleTime: 20_000,
  });
}

export type SavedPayee = { holder: string; bank: string; number: string } | null;

export function payeeQuery(id: string) {
  return queryOptions({
    queryKey: cancelKeys.payee(id),
    queryFn: async (): Promise<SavedPayee> => {
      const r = await supabase.rpc("cancellation_payee", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل حساب العميل.");
      return (r.data as SavedPayee) ?? null;
    },
    staleTime: 60_000,
  });
}

export async function decideCancellation(a: {
  id: string;
  customerFee: number;
  supplierFee: number;
  way: CancelWay;
  refund: Record<string, unknown>;
  note: string;
}): Promise<Cancellation> {
  const r = await supabase.rpc("cancellation_decide", {
    _reservation: a.id,
    _customer_fee: a.customerFee,
    _supplier_fee: a.supplierFee,
    _way: a.way,
    _refund: a.refund as Json,
    _note: a.note,
  });
  if (r.error) fail(r.error, "تعذر حفظ تسوية الإلغاء.");
  return readCancellation(r.data as Record<string, unknown>);
}

/** Money a customer gets back because a paid booking went down — waits for finance (owner 2026-11-29). */
export type Overpaid = {
  id: string;
  reservation_id: string;
  ref: string;
  customer_id: string;
  customer: string;
  currency: string;
  amount: number;
  reason: string;
  status: "pending" | "balance" | "refund";
  refund_amount: number | null;
  request_ref: string | null;
  note: string;
  at: string;
  by: string | null;
  decided_at: string | null;
  decided_by: string | null;
  open_withdrawal: string | null;
};

export const overpaidKeys = {
  list: (status: "pending" | "done") => ["hb", "overpaid", status] as const,
};

export function overpaidQuery(status: "pending" | "done") {
  return queryOptions({
    queryKey: overpaidKeys.list(status),
    queryFn: async (): Promise<Overpaid[]> => {
      const r = await supabase.rpc("booking_overpaid_list" as never, { _status: status } as never);
      if (r.error) fail(r.error, "تعذر تحميل فروق تعديل الحجوزات.");
      return ((r.data as unknown as Overpaid[] | null) ?? []).map((x) => ({
        ...x,
        amount: Number(x.amount) || 0,
        refund_amount: x.refund_amount === null ? null : Number(x.refund_amount),
      }));
    },
    staleTime: 20_000,
  });
}

export async function decideOverpaid(a: {
  id: string;
  way: "balance" | "refund";
  refund: Record<string, unknown>;
  note: string;
}): Promise<{ way: string; request_ref: string | null }> {
  const r = await supabase.rpc(
    "booking_overpaid_decide" as never,
    { _id: a.id, _way: a.way, _refund: a.refund, _note: a.note } as never,
  );
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
  return r.data as unknown as { way: string; request_ref: string | null };
}

/** Where a cancelled booking's money stands (owner 2026-12-06): proposed fees, then finance / the GM's way. */
export type CancelState = {
  status: "pending" | "done";
  currency: string;
  paid: number;
  reason: string | null;
  customer_fee: number;
  supplier_fee: number;
  way: CancelWay | null;
  refund_amount: number | null;
  note: string | null;
  created_at: string;
  by: string | null;
  decided_at: string | null;
  decided_by: string | null;
};

export function cancelStateQuery(reservation: string) {
  return queryOptions({
    queryKey: [...cancelKeys.all, "state", reservation] as const,
    queryFn: async (): Promise<CancelState | null> => {
      const r = await supabase.rpc(
        "booking_cancellation" as never,
        { _reservation: reservation } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل حالة الإلغاء.");
      return (r.data as unknown as CancelState | null) ?? null;
    },
  });
}
