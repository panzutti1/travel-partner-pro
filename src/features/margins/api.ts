import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Json } from "@/integrations/supabase/types";
import { readRules, type MarginKind, type MarginRules } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export const marginKeys = { all: ["min-margins"] as const };

export function marginsQuery() {
  return queryOptions({
    queryKey: marginKeys.all,
    queryFn: async (): Promise<MarginRules> => {
      const r = await supabase.rpc("min_margins_get");
      if (r.error) fail(r.error, "تعذر تحميل الحد الأدنى للمكسب.");
      return readRules(r.data);
    },
    staleTime: 60_000,
  });
}

export async function saveMargins(items: { kind: MarginKind; amount: number }[]) {
  const r = await supabase.rpc("min_margins_save", { _items: items as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ الحد الأدنى للمكسب.");
  return readRules(r.data);
}
