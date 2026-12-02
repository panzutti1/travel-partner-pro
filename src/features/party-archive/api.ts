// «إلغاء عميل / مورد» (owner 2026-12-03): the general manager deletes a customer or supplier that never had any
// movement, for good (`party_archive_check` for the reasons, `party_delete`; migrations `20261203090000_party_archive`,
// `20261203100000_party_delete`).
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

/** Why the party can't be cancelled (empty = it can). */
export async function archiveBlockers(party: string): Promise<string[]> {
  const r = await call("party_archive_check", { _party: party });
  if (r.error) fail(r.error, "تعذر الفحص.");
  const b = (r.data as { blockers?: unknown } | null)?.blockers;
  return Array.isArray(b) ? b.map(String) : [];
}

/** Deletes the party for good (owner 2026-12-03: «يتحذف من السيستم تمامًا»); only a line stays in the audit log. */
export async function deleteParty(party: string, reason: string) {
  const r = await call("party_delete", { _party: party, _reason: reason });
  if (r.error) fail(r.error, "تعذر المسح.");
}
