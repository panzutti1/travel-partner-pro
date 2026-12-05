// Every voucher of a period through the existing `fin_search_documents` (100 a call, read page by page), so the
// cards, filters and pages work on the whole period. Same permission rule as before (the function decides).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Voucher } from "./model";

const STEP = 100;
const MAX = 5000;

export function vouchersQuery(from: string, to: string) {
  return queryOptions({
    queryKey: ["fin", "documents", "period", from, to],
    enabled: !!from && !!to,
    queryFn: async (): Promise<Voucher[]> => {
      const out: Voucher[] = [];
      for (let off = 0; off < MAX; off += STEP) {
        const r = await supabase.rpc("fin_search_documents", {
          _q: "",
          _kind: "all",
          _status: "all",
          _from: from,
          _to: to,
          _limit: STEP,
          _offset: off,
        });
        if (r.error) throw new Error(dbErrorMessage(r.error, "تعذر تحميل السندات."));
        const rows = (r.data ?? []) as unknown as Voucher[];
        out.push(...rows.map((x) => ({ ...x, amount: Number(x.amount) || 0, allocated: Number(x.allocated) || 0 })));
        const total = Number((r.data?.[0] as { total_count?: number } | undefined)?.total_count ?? 0);
        if (rows.length < STEP || out.length >= total) break;
      }
      return out;
    },
  });
}
