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
  /** what one «مقاصة» can settle now = min(cust_owes, sup_owed) */
  nettable: number;
};
export type PartyNet = {
  party: { id: string; name: string; code: string; is_customer: boolean; is_supplier: boolean };
  can_net: boolean;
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
