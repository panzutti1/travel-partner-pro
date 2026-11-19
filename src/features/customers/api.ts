// «العملاء»: public.customer_directory() (every customer) and public.customer_profile(party).
// Keys live under "hb" so every booking / payment change refreshes them too.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { CustomerProfile, CustomerRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const customerKeys = {
  list: ["hb", "customers", "list"] as const,
  one: (id: string) => ["hb", "customers", "one", id] as const,
};

export const customerDirectoryQuery = queryOptions({
  queryKey: customerKeys.list,
  queryFn: async (): Promise<CustomerRow[]> => {
    const r = await supabase.rpc("customer_directory");
    if (r.error) fail(r.error, "تعذر تحميل العملاء.");
    return Array.isArray(r.data) ? (r.data as unknown as CustomerRow[]) : [];
  },
});

/** «شركة» ⇄ «هيئة» (an individual stays an individual). */
export async function setCustomerKind(party: string, kind: "company" | "authority") {
  const r = await supabase.rpc(
    "customer_set_kind" as never,
    { _party: party, _kind: kind } as never,
  );
  if (r.error) fail(r.error as DbErr, "تعذر تغيير نوع العميل.");
}

export function customerProfileQuery(id: string) {
  return queryOptions({
    queryKey: customerKeys.one(id),
    queryFn: async (): Promise<CustomerProfile> => {
      const r = await supabase.rpc("customer_profile", { _party: id });
      if (r.error) fail(r.error, "تعذر تحميل صفحة العميل.");
      return r.data as unknown as CustomerProfile;
    },
    enabled: Boolean(id),
  });
}
