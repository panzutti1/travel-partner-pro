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

/** Kind / type of an existing customer — General Manager only (`customers.classify`, owner 2026-11-28):
 * «شركة سياحة» / «شركة لموظفيها» (stored as company + type) or «هيئة». An individual stays an individual. */
export type ClassifyKind = "travel_agency" | "staff_travel" | "authority";
export async function setCustomerKind(party: string, kind: ClassifyKind) {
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

// ── «غيّر النوع» (owner 2026-12-01): sides of one party — customer / supplier ───────────────────────────────

export type PartySide = "customer" | "supplier";

/** A supplier becomes a customer too, with his kind (`party_make_customer`). */
export async function makeCustomer(party: string, kind: ClassifyKind) {
  const r = await supabase.rpc(
    "party_make_customer" as never,
    { _party: party, _kind: kind } as never,
  );
  if (r.error) fail(r.error as DbErr, "تعذر إضافته كعميل.");
}

/** What keeps a side open (empty = it may be taken away) — GM only (`party_side_check`). */
export async function sideBlockers(party: string, side: PartySide): Promise<string[]> {
  const r = await supabase.rpc(
    "party_side_check" as never,
    { _party: party, _side: side } as never,
  );
  if (r.error) fail(r.error as DbErr, "تعذر الفحص.");
  const b = (r.data as unknown as { blockers?: unknown } | null)?.blockers;
  return Array.isArray(b) ? b.map(String) : [];
}

/** Takes a side away when nothing is open on it — GM only, reason required (`party_side_remove`). */
export async function removeSide(party: string, side: PartySide, reason: string) {
  const r = await supabase.rpc(
    "party_side_remove" as never,
    { _party: party, _side: side, _reason: reason } as never,
  );
  if (r.error) fail(r.error as DbErr, "تعذر الحفظ.");
}
