// Official vouchers: every write goes through public.voucher_* (numbers, versions, status and the
// money-free content are decided on the server).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Lang, TermKey, Terms, VExtras, Voucher, VoucherKind, VoucherList } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const voucherKeys = {
  all: ["vouchers"] as const,
  list: (reservation: string) => ["vouchers", "list", reservation] as const,
  preview: (reservation: string, whole: boolean, kind: string, lang: string, terms: string) =>
    ["vouchers", "preview", reservation, whole, kind, lang, terms] as const,
  search: (q: string, status: string, from: string, to: string) =>
    ["vouchers", "search", q, status, from, to] as const,
  terms: ["vouchers", "terms"] as const,
  settings: ["vouchers", "settings"] as const,
  verify: (token: string) => ["vouchers", "verify", token] as const,
};

export const voucherListQuery = (reservation: string) =>
  queryOptions({
    queryKey: voucherKeys.list(reservation),
    queryFn: async (): Promise<VoucherList> => {
      const r = await supabase.rpc("voucher_list", { _reservation: reservation });
      if (r.error) fail(r.error, "تعذر تحميل الفاوتشرات.");
      return r.data as unknown as VoucherList;
    },
  });

export const voucherPreviewQuery = (
  reservation: string,
  whole: boolean,
  kind: VoucherKind | null,
  lang: Lang,
  terms: Terms | null,
) =>
  queryOptions({
    queryKey: voucherKeys.preview(
      reservation,
      whole,
      kind ?? "",
      lang,
      JSON.stringify(terms ?? {}),
    ),
    queryFn: async (): Promise<Voucher> => {
      const r = await supabase.rpc("voucher_preview", {
        _reservation: reservation,
        _whole_trip: whole,
        ...(kind ? { _kind: kind } : {}),
        _lang: lang,
        ...(terms ? { _terms: terms as unknown as Json } : {}),
      });
      if (r.error) fail(r.error, "تعذر تجهيز المعاينة.");
      return r.data as unknown as Voucher;
    },
    staleTime: 0,
  });

export async function issueVoucher(input: {
  reservation: string;
  whole: boolean;
  kind: VoucherKind | null;
  lang: Lang;
  extras: VExtras;
  terms: Terms | null;
}): Promise<Voucher> {
  const r = await supabase.rpc("voucher_issue", {
    _reservation: input.reservation,
    _whole_trip: input.whole,
    ...(input.kind ? { _kind: input.kind } : {}),
    _lang: input.lang,
    _extras: input.extras as unknown as Json,
    ...(input.terms ? { _terms: input.terms as unknown as Json } : {}),
  });
  if (r.error) fail(r.error, "تعذر إصدار الفاوتشر.");
  return r.data as unknown as Voucher;
}

export async function cancelVoucher(id: string, reason: string): Promise<Voucher> {
  const r = await supabase.rpc("voucher_cancel", { _voucher: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الفاوتشر.");
  return r.data as unknown as Voucher;
}

export async function getVoucher(id: string): Promise<Voucher> {
  const r = await supabase.rpc("voucher_get", { _voucher: id });
  if (r.error) fail(r.error, "تعذر تحميل الفاوتشر.");
  return r.data as unknown as Voucher;
}

/** Delivery tracking; never blocks the action itself. */
export async function logVoucher(
  id: string | null,
  event: "pdf" | "print" | "whatsapp" | "copy_link",
) {
  if (!id) return;
  try {
    await supabase.rpc("voucher_log", { _voucher: id, _event: event });
  } catch {
    /* tracking is best-effort */
  }
}

export const voucherSearchQuery = (q: string, status: string, from: string, to: string) =>
  queryOptions({
    queryKey: voucherKeys.search(q, status, from, to),
    queryFn: async (): Promise<Voucher[]> => {
      const r = await supabase.rpc("voucher_search", {
        _q: q,
        _status: status,
        ...(from ? { _from: from } : {}),
        ...(to ? { _to: to } : {}),
      });
      if (r.error) fail(r.error, "تعذر تحميل الفاوتشرات.");
      return r.data as unknown as Voucher[];
    },
  });

export type TermsRow = { kind: string; lang: Lang; terms: Terms };
export const voucherTermsQuery = queryOptions({
  queryKey: voucherKeys.terms,
  queryFn: async (): Promise<TermsRow[]> => {
    const r = await supabase.from("voucher_terms").select("kind, lang, terms");
    if (r.error) fail(r.error, "تعذر تحميل الشروط.");
    return (r.data ?? []).map((x) => ({
      kind: x.kind,
      lang: x.lang as Lang,
      terms: (x.terms ?? {}) as Terms,
    }));
  },
});
export const voucherSettingsQuery = queryOptions({
  queryKey: voucherKeys.settings,
  queryFn: async () => {
    const r = await supabase
      .from("voucher_settings")
      .select("default_lang, emergency_phone")
      .maybeSingle();
    if (r.error) fail(r.error, "تعذر تحميل إعدادات الفاوتشر.");
    return {
      default_lang: (r.data?.default_lang ?? "ar") as Lang,
      emergency_phone: r.data?.emergency_phone ?? "",
    };
  },
  staleTime: 5 * 60_000,
});

export async function saveTerms(kind: string, lang: Lang, terms: Partial<Record<TermKey, string>>) {
  const r = await supabase.rpc("voucher_terms_save", {
    _kind: kind,
    _lang: lang,
    _terms: terms as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ الشروط.");
}
export async function saveVoucherSettings(lang: Lang, emergency: string) {
  const r = await supabase.rpc("voucher_settings_save", {
    _default_lang: lang,
    _emergency_phone: emergency,
  });
  if (r.error) fail(r.error, "تعذر حفظ الإعدادات.");
}

export type VerifyResult =
  | { found: false }
  | {
      found: true;
      number: string;
      version: number;
      kind: VoucherKind;
      status: Voucher["status"];
      is_current: boolean;
      current_version: number;
      current_status: Voucher["status"];
      issued_at: string;
      lead_guest: string;
      title: string | null;
      start: string | null;
      end: string | null;
      company: { name: string; name_en: string; phone: string; logo_path: string | null } | null;
    };
export const verifyQuery = (token: string) =>
  queryOptions({
    queryKey: voucherKeys.verify(token),
    queryFn: async (): Promise<VerifyResult> => {
      const r = await supabase.rpc("voucher_verify", { _token: token });
      if (r.error) fail(r.error, "تعذر التحقق من الفاوتشر.");
      return r.data as unknown as VerifyResult;
    },
  });
