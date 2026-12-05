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
  /** may mark the customer's notice as arrived */
  can_notice?: boolean;
  entries: {
    id: string;
    date: string;
    gross: number;
    amount: number;
    rate: number;
    document: string;
    notice_received: boolean;
  }[];
};
export type CustomerWht = {
  total: number;
  gross: number;
  count: number;
  bookings: number;
  received?: number;
  pending?: number;
};

export const custWhtKeys = {
  booking: (id: string) => [...whtKeys.all, "cust-booking", id] as const,
  customer: (id: string) => [...whtKeys.all, "customer", id] as const,
};

export function bookingCustWhtQuery(reservation: string) {
  return queryOptions({
    queryKey: custWhtKeys.booking(reservation),
    queryFn: () =>
      rpc<BookingCustWht>(
        "booking_cust_wht",
        { _reservation: reservation },
        "تعذر تحميل خصم العميل.",
      ),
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
  rpc<{
    ref: string;
    amount: number;
    gross: number;
    net: number;
    rate: number;
    duplicate: boolean;
  }>(
    "booking_cust_wht_apply",
    { _key: key, _reservation: reservation, _rate: rate, _vat: true },
    "تعذر تسجيل خصم العميل.",
  );

/** tax the customer keeps at this rate, 0 when nothing is left to withhold on */
export const custTax = (w: BookingCustWht | undefined, rate: CustRate) =>
  Number(w?.quote?.[String(rate) as "3"] ?? 0);

/** the customer's notice arrived or not (owner 2026-11-30: «وصل ولا لأ بس») */
export const setCustNotice = (entry: string, received: boolean) =>
  rpc<{ id: string; notice_received: boolean }>(
    "cust_wht_notice_set",
    { _entry: entry, _received: received },
    "تعذر الحفظ.",
  );

// «الخصم 3%» tab on the customer's page (owner 2026-12-05; migration 20261205160000_customer_wht_page)
export type CustWhtEntry = {
  id: string;
  date: string;
  reservation_id: string;
  ref: string;
  start: string | null;
  gross: number;
  base: number;
  rate: number;
  amount: number;
  document: string;
  notice_received: boolean;
  notice_path: string;
  by: string | null;
};
export type CustomerWhtDetail = {
  settings: { applies: boolean; rate: number };
  tax_id: string;
  total: number;
  gross: number;
  year_total: number;
  received: number;
  pending: number;
  can_apply: boolean;
  can_notice: boolean;
  entries: CustWhtEntry[];
};
export type CustWhtPeriodRow = {
  reservation_id: string;
  ref: string;
  start: string | null;
  due: number;
  paid: number;
  owed: number;
  withheld_gross: number;
  gross: number;
  quote: Record<"1" | "3" | "5", number>;
};
export function customerWhtDetailQuery(party: string) {
  return queryOptions({
    queryKey: [...custWhtKeys.customer(party), "detail"] as const,
    queryFn: () =>
      rpc<CustomerWhtDetail>("customer_wht_detail", { _party: party }, "تعذر تحميل خصم العميل."),
    enabled: !!party,
    retry: false,
  });
}
export const saveCustWhtSettings = (party: string, applies: boolean, rate: CustRate) =>
  rpc<{ applies: boolean; rate: number }>(
    "customer_wht_settings_save",
    { _party: party, _applies: applies, _rate: rate },
    "تعذر حفظ الإعداد.",
  );
export const custWhtPeriodPreview = (party: string, from: string, to: string) =>
  rpc<CustWhtPeriodRow[]>(
    "customer_wht_period_preview",
    { _party: party, _from: from, _to: to },
    "تعذر تحميل الفترة.",
  );

/** what the period dialog may book on a row: a tax > 0 that what is still owed covers */
export const periodRowOk = (r: CustWhtPeriodRow, rate: CustRate) => {
  const t = Number(r.quote?.[String(rate) as "3"] ?? 0);
  return t > 0 && Number(r.owed) + 0.005 >= t;
};

const NOTICE_BUCKET = "cust-wht-notices";
/** the customer's notice (PDF / picture) on a withholding: uploaded, then marked as arrived */
export async function uploadCustNotice(entry: string, file: File) {
  const ext =
    (file.name.split(".").pop() ?? "pdf").toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
  const path = `${entry}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(NOTICE_BUCKET).upload(path, file, { upsert: false });
  if (up.error) throw new Error("تعذر رفع الإشعار.");
  return rpc<{ notice_path: string }>(
    "cust_wht_notice_file_set",
    { _entry: entry, _path: path },
    "تعذر حفظ الإشعار.",
  );
}
export async function custNoticeUrl(path: string) {
  const r = await supabase.storage.from(NOTICE_BUCKET).createSignedUrl(path, 600);
  if (r.error || !r.data) throw new Error("تعذر فتح الإشعار.");
  return r.data.signedUrl;
}
