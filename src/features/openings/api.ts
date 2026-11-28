import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readOpenings, type OpeningKind, type OpeningSide, type PartyOpenings } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export const openingKeys = { one: (party: string) => ["party-openings", party] as const };

export function openingsQuery(party: string) {
  return queryOptions({
    queryKey: openingKeys.one(party),
    queryFn: async (): Promise<PartyOpenings> => {
      const r = await supabase.rpc("party_openings_list", { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل الرصيد الافتتاحي.");
      return readOpenings(r.data);
    },
    staleTime: 30_000,
  });
}

export async function addOpening(p: {
  key: string;
  party: string;
  side: OpeningSide;
  kind: OpeningKind;
  currency: string;
  amount: number;
  date: string;
  note: string;
}) {
  const r = await supabase.rpc("party_opening_add", {
    _key: p.key,
    _party: p.party,
    _side: p.side,
    _kind: p.kind,
    _currency: p.currency,
    _amount: p.amount,
    _date: p.date,
    _note: p.note,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الرصيد الافتتاحي.");
  return r.data;
}

export async function cancelOpening(id: string, reason: string) {
  const r = await supabase.rpc("party_opening_cancel", { _id: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر الإلغاء.");
  return r.data;
}
