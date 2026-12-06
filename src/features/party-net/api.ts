// One account for a party that is customer AND supplier (owner's decisions 2026-11-22): the net from `party_net`.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type NetCurrency = {
  currency: string;
  /** what he still owes us on his bookings with us */
  cust_owes: number;
  /** of `cust_owes`: transfers he sent that finance hasn't confirmed yet (they don't count until then) */
  cust_pending: number;
  /** his confirmed money with us not spent yet */
  cust_credit: number;
  /** what we still owe him on our bookings from him */
  sup_owed: number;
  /** our balance with him (spent on our bookings) */
  our_balance: number;
  /** our insurance with him — shown apart, never in the net */
  our_insurance: number;
  /** cust_owes + our_balance − sup_owed − cust_credit: > 0 he owes us, < 0 we owe him */
  net: number;
  /** what one «مقاصة» can settle now = min(confirmed open dues net of pending transfers, sup_owed) */
  nettable: number;
  /** planned collection at the supplier (recorded at check-in) that covers what we owe him — counted on the supplier statement */
  sup_planned?: number;
  /** planned collection above his cost = ours with him */
  sup_planned_extra?: number;
  /** net once the planned collection is recorded = net + sup_planned + sup_planned_extra (what the statements show) */
  net_expected?: number;
  /** provisional (decision 1, 2026-11-22): cust_owes − cust_pending — for follow-up, never for netting */
  cust_expected?: number;
  /** cancellation fees registered on his bookings and not approved yet (not owed yet) */
  cust_fees_unapproved?: number;
  /** cancellation fees towards him registered and not approved yet (not payable / nettable yet) */
  sup_fees_unapproved?: number;
};
export type PartyNet = {
  party: { id: string; name: string; code: string; is_customer: boolean; is_supplier: boolean };
  can_net: boolean;
  /** live reservations: as customer, as supplier, distinct across both (audit C3) */
  counts?: { customer: number; supplier: number; distinct: number };
  currencies: NetCurrency[];
};

export const partyNetKeys = { one: (id: string) => ["party-net", id] as const };

export const partyNetQuery = (id: string) =>
  queryOptions({
    queryKey: partyNetKeys.one(id),
    queryFn: async (): Promise<PartyNet> => {
      const r = await supabase.rpc("party_net", { _party: id });
      if (r.error) throw new Error(r.error.message.replace(/^.*?:\s*/, "") || "تعذر حساب الصافي");
      return r.data as unknown as PartyNet;
    },
    retry: false,
  });

/**
 * What can be offset per currency (owner 2026-12-06, «وسّعها»; `party_offset_rooms`): he owes us = his open customer
 * bookings + his opening still owed + our free balance with him as a supplier; we owe him = our open supplier
 * bookings + our opening still owed to him + his free credit with us. `room` = the smaller of the two.
 */
export type OffsetRoom = {
  currency: string;
  cust_bookings: number;
  cust_opening: number;
  our_balance: number;
  sup_bookings: number;
  sup_opening: number;
  cust_credit: number;
  he_owes: number;
  we_owe: number;
  room: number;
};
export const offsetRoomsQuery = (id: string) =>
  queryOptions({
    queryKey: [...partyNetKeys.one(id), "offset"] as const,
    queryFn: async (): Promise<Map<string, OffsetRoom>> => {
      const r = await supabase.rpc("party_offset_rooms" as never, { _party: id } as never);
      if (r.error) throw new Error(r.error.message || "تعذر حساب المقاصة");
      const rows = (r.data ?? []) as unknown as OffsetRoom[];
      return new Map(
        rows.map((x) => [
          x.currency,
          Object.fromEntries(
            Object.entries(x).map(([k, v]) => [k, k === "currency" ? v : Number(v)]),
          ) as OffsetRoom,
        ]),
      );
    },
    retry: false,
  });

/** «اعمل مقاصة»: any amount he owes us against any amount we owe him (`party_offset`, reason required). */
export async function partyOffset(
  key: string,
  party: string,
  currency: string,
  amount: number,
  note: string,
) {
  const r = await supabase.rpc(
    "party_offset" as never,
    { _key: key, _party: party, _currency: currency, _amount: amount, _note: note } as never,
  );
  if (r.error) throw new Error(r.error.message || "تعذرت المقاصة");
  return r.data as unknown as {
    ref: string;
    documents: { ref: string; kind: string; amount: number }[];
  };
}

/** «مقارنة أسعاره» — `party_price_compare`: his average cost per unit next to the other suppliers (last year). */
export type PriceItem = {
  key: string;
  name: string;
  kind: string;
  currency: string;
  unit: "room_night" | "person" | "booking";
  his: { bookings: number; units: number; avg: number };
  others: { id: string; name: string; bookings: number; units: number; avg: number }[];
  others_avg: number | null;
};
export type PriceCompare = { since: string; items: PriceItem[] };

export const priceCompareQuery = (id: string) =>
  queryOptions({
    queryKey: ["party-net", "prices", id] as const,
    queryFn: async (): Promise<PriceCompare> => {
      const r = await supabase.rpc("party_price_compare", { _party: id });
      if (r.error)
        throw new Error(r.error.message.replace(/^.*?:\s*/, "") || "تعذر تحميل المقارنة");
      return r.data as unknown as PriceCompare;
    },
    retry: false,
  });
