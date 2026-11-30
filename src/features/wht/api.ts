// «الخصم تحت حساب الضريبة»: every read and write goes through public.* RPCs over ops_private (migration
// 20261201090000_supplier_wht). Not in the generated types yet → called with `as never`.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { WhtNotice, WhtSettings } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : fallback);
}
async function rpc<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  const r = await supabase.rpc(fn as never, args as never);
  if (r.error) fail(r.error, fallback);
  return r.data as T;
}

export const whtKeys = {
  all: ["wht"] as const,
  supplier: (id: string) => ["wht", "supplier", id] as const,
  booking: (id: string) => ["wht", "booking", id] as const,
  requests: (ids: string[]) => ["wht", "requests", ids.join(",")] as const,
};

export type SupplierWhtEntry = {
  id: string;
  date: string;
  /** the booking's service start — notices «عن الفترة» go by it */
  service_date: string;
  ref: string | null;
  reservation_id: string | null;
  gross: number;
  base: number;
  rate: number;
  amount: number;
  source: "transfer" | "period" | "booking";
  request: string | null;
  document: string;
  notice: string | null;
  notice_id: string | null;
};
export type SupplierWhtNoticeRow = {
  id: string;
  no: string;
  scope: "booking" | "period";
  reservation_ref: string | null;
  date_from: string | null;
  date_to: string | null;
  gross: number;
  amount: number;
  status: "final" | "void";
  issued_at: string;
  void_reason: string | null;
};
export type SupplierWht = {
  settings: WhtSettings;
  tax_id: string;
  legal_name: string;
  can_settings: boolean;
  can_apply: boolean;
  can_void: boolean;
  entries: SupplierWhtEntry[];
  notices: SupplierWhtNoticeRow[];
  /** paid to the tax authority for him vs still to pay (each quarter's payments shared over its entries) */
  remit?: { remitted: number; pending: number; total: number };
};
export function supplierWhtQuery(party: string) {
  return queryOptions({
    queryKey: whtKeys.supplier(party),
    queryFn: () => rpc<SupplierWht>("supplier_wht", { _party: party }, "تعذر تحميل الخصم تحت حساب الضريبة."),
    retry: false,
  });
}

export type BookingWht = {
  supplier_id: string | null;
  supplier?: string;
  can_cost?: boolean;
  /** a transfer request is open on the booking: the 3% is ticked there, not here */
  open_request?: boolean;
  /** may record the 3% right now (booking team / finance) */
  can_now?: boolean;
  tax_id?: string;
  ref?: string;
  settings?: WhtSettings;
  cost?: number | null;
  withheld_gross?: number;
  preliminary?: { gross: number; base: number; amount: number; rate: number } | null;
  entries?: { date: string; gross: number; amount: number; rate: number; notice: string | null; notice_id: string | null }[];
  notices?: { id: string; no: string; amount: number; status: "final" | "void" }[];
  company?: WhtNotice["company"];
};
export function bookingWhtQuery(reservation: string) {
  return queryOptions({
    queryKey: whtKeys.booking(reservation),
    queryFn: () => rpc<BookingWht>("booking_wht", { _reservation: reservation }, "تعذر تحميل الخصم على الحجز."),
    retry: false,
  });
}

export type WhtQuote = {
  party_id: string;
  allowed: boolean;
  apply_default: boolean;
  rate: number;
  vat_inclusive: boolean;
  gross: number;
  base: number;
  amount: number;
  net: number;
};
export function whtQuoteQuery(party: string | null, currency: string, gross: number) {
  return queryOptions({
    queryKey: ["wht", "quote", party, currency, gross] as const,
    queryFn: () =>
      rpc<WhtQuote>("supplier_wht_quote", { _party: party, _currency: currency, _gross: gross }, "تعذر حساب الخصم."),
    enabled: !!party && gross > 0,
    placeholderData: (prev) => prev,
  });
}

export type RequestWht = {
  id: string;
  rate: number | null;
  amount: number;
  net: number;
  document: string | null;
  can_set: boolean;
};
export function requestsWhtQuery(ids: string[]) {
  return queryOptions({
    queryKey: whtKeys.requests(ids),
    queryFn: async () => {
      const rows = await rpc<RequestWht[]>("transfer_requests_wht", { _ids: ids }, "تعذر تحميل الخصم.");
      return new Map((rows ?? []).map((r) => [r.id, { ...r, amount: Number(r.amount), net: Number(r.net) }]));
    },
    enabled: ids.length > 0,
    placeholderData: (prev) => prev,
  });
}

export const setRequestWht = (id: string, apply: boolean) =>
  rpc<{ id: string; rate: number | null; amount: number; net: number }>(
    "transfer_request_wht_set",
    { _id: id, _apply: apply },
    "تعذر حفظ الخصم على الطلب.",
  );

export const saveWhtSettings = (party: string, s: Omit<WhtSettings, "party_id">) =>
  rpc<WhtSettings>(
    "supplier_wht_settings_save",
    { _party: party, _apply: s.apply_default, _rate: s.rate, _vat: s.vat_inclusive, _mode: s.notice_mode },
    "تعذر حفظ الإعدادات.",
  );

export type PeriodRow = {
  reservation_id: string;
  ref: string;
  start_date: string;
  title: string;
  gross: number;
  withheld_gross: number;
  open_gross: number;
  paid: number;
};
export const periodPreview = async (party: string, from: string, to: string) => {
  const r = await rpc<{ rate: number; vat_inclusive: boolean; rows: PeriodRow[] }>(
    "supplier_wht_period_preview",
    { _party: party, _from: from, _to: to },
    "تعذر تحميل حجوزات الفترة.",
  );
  return {
    ...r,
    rows: (r.rows ?? []).map((x) => ({
      ...x,
      gross: Number(x.gross),
      withheld_gross: Number(x.withheld_gross),
      open_gross: Number(x.open_gross),
      paid: Number(x.paid),
    })),
  };
};
export const periodApply = (key: string, party: string, from: string, to: string, items: { reservation_id: string; gross: number }[]) =>
  rpc<{ ref: string; amount: number; gross: number; bookings: number; balance: number }>(
    "supplier_wht_period_apply",
    { _key: key, _party: party, _from: from, _to: to, _items: items },
    "تعذر تسجيل الخصم.",
  );

export const issueNotice = (party: string, scope: "booking" | "period", reservation: string | null, from: string | null, to: string | null) =>
  rpc<WhtNotice>(
    "wht_notice_issue",
    { _party: party, _scope: scope, _reservation: reservation, _from: from, _to: to },
    "تعذر إصدار الإشعار.",
  );
export const getNotice = (id: string) => rpc<WhtNotice>("wht_notice_get", { _id: id }, "تعذر فتح الإشعار.");
export const voidNotice = (id: string, reason: string) =>
  rpc<WhtNotice>("wht_notice_void", { _id: id, _reason: reason }, "تعذر إلغاء الإشعار.");

/** «طبّق الخصم 3%» on a booking now (owner 2026-11-30: «يسجل الخصم فوراً») — idempotent by key */
export const applyBookingWht = (key: string, reservation: string) =>
  rpc<{ ref: string; amount: number; gross: number; net: number; rate: number; duplicate: boolean }>(
    "booking_wht_apply",
    { _key: key, _reservation: reservation },
    "تعذر تسجيل الخصم على الحجز.",
  );
