// «إدارة الموقع» and «طلبات الموقع» talk to public.web_* (invoker wrappers over ops_private).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import type { AdminList, RateRooms, WebRequest } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const webKeys = {
  all: ["web"] as const,
  admin: ["web", "admin"] as const,
  requests: (s: string) => ["web", "requests", s] as const,
  rate: (id: string) => ["web", "rate", id] as const,
  hotelSeasons: (id: string) => ["web", "seasons", id] as const,
  offerPrices: (id: string) => ["web", "offer-prices", id] as const,
};

export const webAdminQuery = queryOptions({
  queryKey: webKeys.admin,
  queryFn: async () => {
    const r = await supabase.rpc("web_admin_list");
    if (r.error) fail(r.error, "تعذر تحميل بيانات الموقع.");
    return r.data as unknown as AdminList;
  },
});

export async function setListing(kind: "hotel" | "offer", id: string, p: Record<string, unknown>) {
  const r = await supabase.rpc("web_listing_set", { _kind: kind, _id: id, _p: p as Json });
  if (r.error) fail(r.error, "تعذر الحفظ.");
}

/** General sell seasons of a hotel still running (B2B prices live in them). */
export function hotelSeasonsQuery(hotel: string) {
  return queryOptions({
    queryKey: webKeys.hotelSeasons(hotel),
    queryFn: async () => {
      const today = new Date().toISOString().slice(0, 10);
      const r = await supabase
        .from("stay_rates")
        .select("id,meal_plan,currency,valid_from,valid_to")
        .eq("accommodation_id", hotel)
        .eq("kind", "sell")
        .eq("status", "active")
        .is("customer_party_id", null)
        .is("category_id", null)
        .gte("valid_to", today)
        .order("valid_from");
      if (r.error) fail(r.error, "تعذر تحميل مواسم البيع.");
      return r.data ?? [];
    },
  });
}

export function rateRoomsQuery(rate: string) {
  return queryOptions({
    queryKey: webKeys.rate(rate),
    queryFn: async () => {
      const r = await supabase.rpc("web_rate_rooms_get", { _rate: rate });
      if (r.error) fail(r.error, "تعذر تحميل الغرف.");
      return r.data as unknown as RateRooms;
    },
  });
}

export async function saveRateRooms(
  rate: string,
  items: { room_type_id: string; weekday: number | null; weekend: number | null }[],
) {
  const r = await supabase.rpc("web_rate_rooms_save", {
    _rate: rate,
    _items: items as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ أسعار B2B.");
}

export function offerB2BQuery(offer: string) {
  return queryOptions({
    queryKey: webKeys.offerPrices(offer),
    queryFn: async () => {
      const r = await supabase
        .from("web_offer_prices" as never)
        .select("prices,from_price")
        .eq("offer_id", offer)
        .maybeSingle();
      if (r.error) fail(r.error, "تعذر تحميل سعر B2B.");
      return (
        (r.data as { prices: Record<string, unknown>; from_price: number | null } | null) ?? null
      );
    },
  });
}

export async function saveOfferB2B(offer: string, prices: Record<string, unknown>) {
  const r = await supabase.rpc("web_offer_price_save", { _offer: offer, _prices: prices as Json });
  if (r.error) fail(r.error, "تعذر حفظ سعر B2B.");
  return r.data as number | null;
}

export type RequestsPage = { counts: Partial<Record<string, number>> | null; rows: WebRequest[] };

export function webRequestsQuery(status: "" | "converted" | "rejected") {
  return queryOptions({
    queryKey: webKeys.requests(status),
    queryFn: async () => {
      const r = await supabase.rpc("web_requests_list", { _status: status });
      if (r.error) fail(r.error, "تعذر تحميل طلبات الموقع.");
      return r.data as unknown as RequestsPage;
    },
    refetchInterval: 60_000,
  });
}

export async function requestAct(
  id: string,
  action: "assign" | "note" | "reject" | "reopen" | "convert",
  note = "",
  reservation: string | null = null,
) {
  const r = await supabase.rpc("web_request_act", {
    _id: id,
    _action: action,
    _note: note,
    ...(reservation ? { _reservation: reservation } : {}),
  });
  if (r.error) fail(r.error, "تعذر حفظ الإجراء.");
}
