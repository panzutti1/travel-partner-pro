import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readPayments, type CashPayment } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export function cashPaymentsQuery(p: {
  from?: string;
  to?: string;
  reservations?: readonly string[];
}) {
  return queryOptions({
    queryKey: [
      "hb",
      "cash-payments",
      p.from ?? "",
      p.to ?? "",
      (p.reservations ?? []).join(","),
    ] as const,
    queryFn: async (): Promise<CashPayment[]> => {
      const r = await supabase.rpc("cash_payments", {
        _from: (p.from || null) as unknown as string,
        _to: (p.to || null) as unknown as string,
        _reservations: (p.reservations?.length ? [...p.reservations] : null) as unknown as string[],
      });
      if (r.error) fail(r.error, "تعذر تحميل إيصالات الصرف.");
      return readPayments(r.data);
    },
    staleTime: 20_000,
  });
}
