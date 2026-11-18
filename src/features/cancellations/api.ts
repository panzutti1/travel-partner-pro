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
