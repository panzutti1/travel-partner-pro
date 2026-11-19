import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readReceipts, type CashReceipt } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export function cashReceiptsQuery(p: {
  from?: string;
  to?: string;
  reservations?: readonly string[];
}) {
  return queryOptions({
    queryKey: [
      "hb",
      "cash-receipts",
      p.from ?? "",
      p.to ?? "",
      (p.reservations ?? []).join(","),
    ] as const,
    queryFn: async (): Promise<CashReceipt[]> => {
      const r = await supabase.rpc("cash_receipts", {
        _from: (p.from || null) as unknown as string,
        _to: (p.to || null) as unknown as string,
        _reservations: (p.reservations?.length ? [...p.reservations] : null) as unknown as string[],
      });
      if (r.error) fail(r.error, "تعذر تحميل إيصالات النقدية.");
      return readReceipts(r.data);
    },
    staleTime: 20_000,
  });
}
