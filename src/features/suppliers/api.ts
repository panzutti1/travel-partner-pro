// «الموردين»: public.supplier_directory() (every supplier) and public.supplier_profile(party).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { SupplierProfile, SupplierRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const supplierKeys = {
  all: ["suppliers"] as const,
  list: ["suppliers", "list"] as const,
  one: (id: string) => ["suppliers", "one", id] as const,
};

export const supplierDirectoryQuery = queryOptions({
  queryKey: supplierKeys.list,
  queryFn: async (): Promise<SupplierRow[]> => {
    const r = await supabase.rpc("supplier_directory");
    if (r.error) fail(r.error, "تعذر تحميل الموردين.");
    return (r.data ?? []) as unknown as SupplierRow[];
  },
});

export function supplierProfileQuery(id: string) {
  return queryOptions({
    queryKey: supplierKeys.one(id),
    enabled: Boolean(id),
    queryFn: async (): Promise<SupplierProfile> => {
      const r = await supabase.rpc("supplier_profile", { _party: id });
      if (r.error) fail(r.error, "تعذر تحميل صفحة المورد.");
      return r.data as unknown as SupplierProfile;
    },
  });
}

/** «شركة»: one company with what it offers (hotel intermediary and / or services). Returns the party id. */
export async function saveCompany(party: string | null, payload: Record<string, unknown>) {
  const r = await supabase.rpc("supplier_company_save", {
    _party: party as string,
    _p: payload as never,
  });
  if (r.error) fail(r.error, "تعذر حفظ الشركة.");
  return r.data as string;
}

/** Every list a new / edited company can show up in. */
export const companyQueryKeys = [
  supplierKeys.all,
  ["hb", "service-suppliers"],
  ["new-booking", "sources"],
  ["md"],
  ["nb", "offer-suppliers"],
] as const;
