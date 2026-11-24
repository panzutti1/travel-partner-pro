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

/** Group-level supplier settlement: one result per (group, supplier, currency). */
export type GroupSupplierSettlement = {
  group_id: string;
  supplier_id: string;
  currency: string;
  status: "ok" | "incomplete_cost" | "no_supplier_services";
  services: number;
  supplier_cost?: number;
  supplier_paid_confirmed?: number;
  direct_collected_confirmed?: number;
  direct_collection_planned?: number;
  supplier_remaining_confirmed?: number | null;
  supplier_remaining_expected?: number | null;
  our_credit_confirmed?: number | null;
  our_credit_expected?: number | null;
  missing_cost_lines?: number;
};

export function supplierGroupSettlementsQuery(
  supplierId: string,
  bookings: readonly { reservation_id: string; currency: string }[],
) {
  // Use only known reservation identifiers: no exchange conversion or client-side netting across suppliers.
  const targets = [...new Map(
    bookings.filter((b) => b.reservation_id && b.currency)
      .map((b) => [`${b.reservation_id}:${b.currency}`, b]),
  ).values()];
  return queryOptions({
    queryKey: [...supplierKeys.one(supplierId), "group-settlements", targets.map((t) => `${t.reservation_id}:${t.currency}`).sort()] as const,
    queryFn: async (): Promise<GroupSupplierSettlement[]> => {
      const results = await Promise.all(targets.map(async (t) => {
        const r = await supabase.rpc("group_supplier_settlement" as never, {
          _reservation: t.reservation_id,
          _supplier: supplierId,
          _currency: t.currency,
        } as never);
        if (r.error) fail(r.error, "تعذر تحميل التسويات المالية المجمعة.");
        return r.data as unknown as GroupSupplierSettlement;
      }));
      return [...new Map(results.map((x) => [`${x.group_id}:${x.currency}`, x])).values()];
    },
    enabled: Boolean(supplierId) && targets.length > 0,
    retry: false,
  });
}
