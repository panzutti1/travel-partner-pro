// «كشف الوصول»: public.booking_manifest(from, to) and public.booking_no_show(reservation, on, note).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { ManifestRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const manifestKeys = {
  all: ["manifest"] as const,
  range: (from: string, to: string) => ["manifest", from, to] as const,
};

export function manifestQuery(from: string, to: string) {
  return queryOptions({
    queryKey: manifestKeys.range(from, to),
    queryFn: async (): Promise<ManifestRow[]> => {
      const r = await supabase.rpc("booking_manifest", { _from: from, _to: to });
      if (r.error) fail(r.error, "تعذر تحميل كشف الوصول.");
      return ((r.data ?? []) as unknown as ManifestRow[]).map((x) => ({
        ...x,
        due: Number(x.due),
        paid: Number(x.paid),
        outstanding: Number(x.outstanding),
        at_hotel: Number(x.at_hotel),
        on_arrival: Number(x.on_arrival),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

/** «لم يسكن» (on) or undo it (off). A flag only — finance decides about the money. */
export async function setNoShow(id: string, on: boolean, note: string) {
  const r = await supabase.rpc("booking_no_show", { _reservation: id, _on: on, _note: note });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}
