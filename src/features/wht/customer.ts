// Customers who withhold 3% from US (owner 2026-11-30; migration 20261201120000_customer_wht): the customer transfers
// the net, the 3% closes the booking at once and stays with the tax authority for us (ledger 1270). Not an expense.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { whtKeys } from "./api";

async function rpc<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const r = await supabase.rpc(fn as never, args as never);
  if (r.error) {
    const msg = r.error.message ?? "";
    throw new Error(/[؀-ۿ]/.test(msg) ? msg : fallback);
  }
  return r.data as T;
}

export type CustRate = 1 | 3 | 5;
export const CUST_RATES: CustRate[] = [1, 3, 5];

export type BookingCustWht = {
  customer_id: string | null;
  ref: string;
  can_apply: boolean;
  due: number;
  paid: number;
  withheld_gross: number;
  /** what the customer has not withheld on yet */
  gross: number;
  /** tax at 1 / 3 / 5 % on `gross`, prices incl. 14% VAT */
  quote: Record<"1" | "3" | "5", number>;
  entries: { date: string; gross: number; amount: number; rate: number; document: string }[];
};
export type CustomerWht = { total: number; gross: number; count: number; bookings: number };

export const custWhtKeys = {
  booking: (id: string) => [...whtKeys.all, "cust-booking", id] as const,
  customer: (id: string) => [...whtKeys.all, "customer", id] as const,
};

export function bookingCustWhtQuery(reservation: string) {
  return queryOptions({
    queryKey: custWhtKeys.booking(reservation),
    queryFn: () => rpc<BookingCustWht>("booking_cust_wht", { _reservation: reservation }, "تعذر تحميل خصم العميل."),
    enabled: !!reservation,
    retry: false,
  });
}
export function customerWhtQuery(party: string) {
  return queryOptions({
    queryKey: custWhtKeys.customer(party),
    queryFn: () => rpc<CustomerWht>("customer_wht", { _party: party }, "تعذر تحميل خصم العميل."),
    enabled: !!party,
    retry: false,
  });
}
export const applyCustWht = (key: string, reservation: string, rate: CustRate) =>
  rpc<{ ref: string; amount: number; gross: number; net: number; rate: number; duplicate: boolean }>(
    "booking_cust_wht_apply",
    { _key: key, _reservation: reservation, _rate: rate, _vat: true },
    "تعذر تسجيل خصم العميل.",
  );

/** tax the customer keeps at this rate, 0 when nothing is left to withhold on */
export const custTax = (w: BookingCustWht | undefined, rate: CustRate) => Number(w?.quote?.[String(rate) as "3"] ?? 0);
