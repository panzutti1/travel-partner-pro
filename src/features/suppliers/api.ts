// «الموردين»: public.supplier_directory() (every supplier) and public.supplier_profile(party).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { toast } from "sonner";
import { makeCustomer } from "@/features/customers/api";
import type { SupplierProfile, SupplierRow } from "./model";
import { companyPayload, type CompanyDraft } from "./company";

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
  /** the one number (owner 2026-11-24) */
  supplier_payable?: number | null;
  our_credit?: number | null;
  customer_pays_hotel?: number;
  hotel_name?: string | null;
  missing_cost_lines?: number;
};

export function supplierGroupSettlementsQuery(supplierId: string) {
  return queryOptions({
    queryKey: [...supplierKeys.one(supplierId), "group-settlements"] as const,
    enabled: Boolean(supplierId),
    retry: false,
    queryFn: async (): Promise<GroupSupplierSettlement[]> => {
      const r = await supabase.rpc("supplier_group_settlements" as never, {
        _supplier: supplierId,
      } as never);
      if (r.error) fail(r.error, "تعذر تحميل التسويات المالية المجمعة.");
      return (r.data ?? []) as unknown as GroupSupplierSettlement[];
    },
  });
}

/** Saves the company, then — when «الشركة دي كمان بتحجز عندنا» was ticked for a new customer — makes him a customer
 *  with his kind (`party_make_customer`). The supplier is never saved twice: a failure on the customer part is a
 *  toast, and «غيّر النوع» finishes it later. */
export async function saveCompanyFull(party: string | null, d: CompanyDraft): Promise<string> {
  const id = await saveCompany(party, companyPayload(d));
  if (d.isCustomer && !d.wasCustomer && d.customerKind) {
    try {
      await makeCustomer(id, d.customerKind);
    } catch (e) {
      toast.error(
        `المورد اتحفظ، بس متسجلش كعميل: ${e instanceof Error ? e.message : "خطأ"} — كمّلها من «غيّر النوع».`,
      );
    }
  }
  return id;
}
