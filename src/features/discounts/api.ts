import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readDiscounts, type DiscountSide, type PartyDiscounts } from "./model";

function fail(error: { message?: string }, fallback: string): never {
  const msg = error.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error as never, fallback));
}

export const discountKeys = { one: (party: string) => ["party-discounts", party] as const };

export function discountsQuery(party: string) {
  return queryOptions({
    queryKey: discountKeys.one(party),
    queryFn: async (): Promise<PartyDiscounts> => {
      const r = await supabase.rpc("party_discounts_list", { _party: party });
      if (r.error) fail(r.error, "تعذر تحميل الخصومات.");
      return readDiscounts(r.data);
    },
    staleTime: 30_000,
  });
}

export async function addDiscount(p: {
  key: string;
  party: string;
  side: DiscountSide;
  currency: string;
  amount: number;
  reason: string;
}) {
  const r = await supabase.rpc("party_discount_add", {
    _key: p.key,
    _party: p.party,
    _side: p.side,
    _currency: p.currency,
    _amount: p.amount,
    _reason: p.reason,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الخصم.");
  return r.data;
}

export async function addAddition(p: {
  key: string;
  party: string;
  side: DiscountSide;
  currency: string;
  amount: number;
  reason: string;
}) {
  const r = await supabase.rpc("party_addition_add", {
    _key: p.key,
    _party: p.party,
    _side: p.side,
    _currency: p.currency,
    _amount: p.amount,
    _reason: p.reason,
  });
  if (r.error) fail(r.error, "تعذر تسجيل الإضافة.");
  return r.data;
}

export async function cancelAdjustment(p: {
  kind: "discount" | "addition";
  id: string;
  reason: string;
}) {
  const r = await supabase.rpc("party_adjustment_cancel", {
    _kind: p.kind,
    _id: p.id,
    _reason: p.reason,
  });
  if (r.error) fail(r.error, "تعذر الإلغاء.");
  return r.data;
}
