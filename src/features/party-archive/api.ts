// «إلغاء عميل / مورد» (owner 2026-12-03): the general manager cancels a customer or supplier that never had any
// movement — archived, hidden from the lists, reason kept, restorable (`party_archive*`, migration
// `20261203090000_party_archive`).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
type Rpc = (fn: string, a?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbErr }>;
const call = (fn: string, a?: Record<string, unknown>) =>
  (supabase.rpc as unknown as Rpc).bind(supabase)(fn, a);

export type ArchivedParty = {
  id: string;
  code: string;
  name: string;
  is_customer: boolean;
  is_supplier: boolean;
  archived_at: string | null;
  reason: string;
  by: string | null;
};

export const archiveKeys = { list: ["party-archive", "list"] as const };

export const archivedListQuery = queryOptions({
  queryKey: archiveKeys.list,
  queryFn: async (): Promise<ArchivedParty[]> => {
    const r = await call("party_archived_list");
    if (r.error) fail(r.error, "تعذر تحميل الملغيين.");
    return Array.isArray(r.data) ? (r.data as ArchivedParty[]) : [];
  },
});

/** Why the party can't be cancelled (empty = it can). */
export async function archiveBlockers(party: string): Promise<string[]> {
  const r = await call("party_archive_check", { _party: party });
  if (r.error) fail(r.error, "تعذر الفحص.");
  const b = (r.data as { blockers?: unknown } | null)?.blockers;
  return Array.isArray(b) ? b.map(String) : [];
}

export async function archiveParty(party: string, reason: string) {
  const r = await call("party_archive", { _party: party, _reason: reason });
  if (r.error) fail(r.error, "تعذر الإلغاء.");
}

export async function restoreParty(party: string) {
  const r = await call("party_restore", { _party: party });
  if (r.error) fail(r.error, "تعذر الرجوع.");
}
