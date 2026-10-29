// Finance desk data: supplier payables, all bookings for collection, and the setters for payment terms.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";

type Fns = Database["public"]["Functions"];
export type Payable = Fns["supplier_payables"]["Returns"][number];

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const fdKeys = {
  all: ["fd"] as const,
  payables: ["fd", "payables"] as const,
  board: (q: string) => ["fd", "board", q] as const,
  terms: (party: string) => ["fd", "terms", party] as const,
};

export const payablesQuery = queryOptions({
  queryKey: fdKeys.payables,
  queryFn: async (): Promise<Payable[]> => {
    const r = await supabase.rpc("supplier_payables");
    if (r.error) fail(r.error, "تعذر تحميل مستحقات الموردين.");
    return r.data ?? [];
  },
});

/** Hotel and service bookings together (collection works across both). */
export function allBookingsQuery(q: string) {
  return queryOptions({
    queryKey: fdKeys.board(q),
    queryFn: async () => {
      const r = await supabase.rpc("booking_board", { _kind: "", _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

export function paymentTermsQuery(party: string) {
  return queryOptions({
    queryKey: fdKeys.terms(party),
    queryFn: async (): Promise<number> => {
      const r = await supabase
        .from("parties")
        .select("payment_due_days")
        .eq("id", party)
        .maybeSingle();
      if (r.error) fail(r.error, "تعذر تحميل مدة الدفع.");
      return r.data?.payment_due_days ?? 3;
    },
  });
}

export async function setPaymentDays(party: string, days: number) {
  const r = await supabase.rpc("supplier_set_payment_days", { _party: party, _days: days });
  if (r.error) fail(r.error, "تعذر حفظ مدة الدفع.");
}

export async function setSupplierDue(reservation: string, date: string | null, reason: string) {
  const r = await supabase.rpc("booking_set_supplier_due", {
    _reservation: reservation,
    _date: date as string,
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر حفظ ميعاد الدفع.");
}
