// Transfer requests («طلبات التحويل»): every write goes through public.transfer_request_* functions. The server
// checks who may ask (any active employee), approve (general manager) and pay (finance), and the money rules.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";

type Fns = Database["public"]["Functions"];
export type TransferRequest = Fns["transfer_requests_list"]["Returns"][number];
export type SourceAccount = Fns["transfer_request_sources"]["Returns"][number];
export type DepositBooking = Fns["transfer_request_bookings"]["Returns"][number];
export type RequestScope = "mine" | "approval" | "urgent" | "refunds" | "all";
export type Purpose =
  "customer_withdrawal" | "supplier_deposit" | "supplier_insurance" | "supplier_balance" | "other";
export type Category = "mission" | "purchase" | "other";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const nullable = <T>(v: T | null): T => v as T;

export const trKeys = {
  all: ["tr"] as const,
  list: (scope: RequestScope, q: string) => ["tr", "list", scope, q] as const,
};

export function requestsQuery(scope: RequestScope, q: string) {
  return queryOptions({
    queryKey: trKeys.list(scope, q),
    queryFn: async () => {
      const r = await supabase.rpc("transfer_requests_list", { _scope: scope, _q: q });
      if (r.error) fail(r.error, "تعذر تحميل طلبات التحويل.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

/** «رصيدنا عند الموردين»: money we paid suppliers above what their bookings cost now (owner 2026-11-28). */
export type SupplierBalance = {
  supplier_id: string;
  supplier: string;
  currency: string;
  balance: number;
  insurance: number;
  last_offset: string | null;
};
export const supplierBalancesQuery = queryOptions({
  queryKey: ["tr", "supplier-balances"] as const,
  queryFn: async (): Promise<SupplierBalance[]> => {
    const r = await supabase.rpc("supplier_balances_due" as never);
    if (r.error) fail(r.error, "تعذر تحميل رصيدنا عند الموردين.");
    return ((r.data ?? []) as unknown as SupplierBalance[]).map((x) => ({
      ...x,
      balance: Number(x.balance),
      insurance: Number(x.insurance),
    }));
  },
});

export const sourcesQuery = queryOptions({
  queryKey: ["tr", "sources"] as const,
  queryFn: async () => {
    const r = await supabase.rpc("transfer_request_sources");
    if (r.error) fail(r.error, "تعذر تحميل الخزائن والحسابات.");
    return r.data ?? [];
  },
  staleTime: 60_000,
});

export function depositBookingsQuery(q: string) {
  return queryOptions({
    queryKey: ["tr", "bookings", q] as const,
    queryFn: async () => {
      const r = await supabase.rpc("transfer_request_bookings", { _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات.");
      return r.data ?? [];
    },
    placeholderData: (prev) => prev,
  });
}

/** What a supplier-deposit request will carry: the reason the GM reads and the saved payout account. */
export type DepositPreview = {
  reason: string;
  supplier_id?: string;
  /** our balance / insurance with that supplier — only for finance / GM (supplier_payments.create) */
  pool?: { balance: number; insurance: number } | null;
  account: { holder: string; bank: string; label: string; currency: string; number: string } | null;
  /**
   * The whole commercial booking (booking group) with this supplier: what a request may still ask
   * (`request_room`, checked again by the server). Cost figures only for supplier_costs.view.
   */
  group?: {
    status: string;
    periods: number;
    refs: string[];
    currency: string;
    request_ref: string;
    requests_open: number;
    request_room: number | null;
    supplier_cost?: number | null;
    supplier_paid_confirmed?: number;
    direct_collected_confirmed?: number;
    offset_confirmed?: number;
    direct_collection_planned?: number;
    supplier_remaining_confirmed?: number | null;
    supplier_remaining_expected?: number | null;
    supplier_payable?: number | null;
    hotel_name?: string | null;
  } | null;
};
export function depositPreviewQuery(reservation: string | null, amount: number) {
  return queryOptions({
    queryKey: ["tr", "deposit-preview", reservation, amount] as const,
    queryFn: async (): Promise<DepositPreview> => {
      const r = await supabase.rpc("transfer_request_deposit_preview", {
        _reservation: reservation as string,
        _amount: amount,
      });
      if (r.error) fail(r.error, "تعذر تجهيز بيانات الطلب.");
      return r.data as unknown as DepositPreview;
    },
    enabled: !!reservation,
    placeholderData: (prev) => prev,
  });
}

export async function createRequest(a: {
  purpose: Purpose;
  amount: number;
  description: string;
  sourceKind: "bank" | "cashbox";
  sourceAccount: string | null;
  category: Category | "";
  department: string;
  party: string | null;
  reservation: string | null;
  currency: string;
  payeeName: string;
  payeeBank: string;
  payeeAccount: string;
}) {
  const r = await supabase.rpc("transfer_request_create", {
    _purpose: a.purpose,
    _amount: a.amount,
    _description: a.description,
    _source_kind: a.sourceKind,
    _source_account: nullable(a.sourceAccount),
    _category: a.category,
    _department: a.department,
    _party: nullable(a.party),
    _reservation: nullable(a.reservation),
    _currency: a.currency,
    _payee_name: a.payeeName,
    _payee_bank: a.payeeBank,
    _payee_account: a.payeeAccount,
  });
  if (r.error) fail(r.error, "تعذر إرسال الطلب.");
  return r.data as unknown as { id: string; ref: string };
}

export async function cancelRequest(id: string, reason: string) {
  const r = await supabase.rpc("transfer_request_cancel", { _id: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الطلب.");
}

export async function decideRequest(
  id: string,
  approve: boolean,
  account: string | null,
  note: string,
) {
  const r = await supabase.rpc("transfer_request_decide", {
    _id: id,
    _approve: approve,
    _account: nullable(account),
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
}

export const RECEIPT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
export async function uploadReceipt(requestId: string, file: File): Promise<string> {
  if (!RECEIPT_ACCEPT.split(",").includes(file.type))
    throw new Error("الإيصال يجب أن يكون صورة (JPG/PNG/WEBP) أو PDF");
  if (file.size > 10 * 1024 * 1024) throw new Error("الملف أكبر من 10 ميجا");
  const ext =
    file.type === "application/pdf"
      ? "pdf"
      : file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
  const path = `${requestId}/receipt-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("transfer-receipts")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الإيصال: ${up.error.message}`);
  return path;
}

export async function receiptUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("transfer-receipts").createSignedUrl(path, 300);
  if (r.error || !r.data) throw new Error("تعذر فتح الإيصال");
  return r.data.signedUrl;
}

export async function executeRequest(a: {
  key: string;
  id: string;
  method: string;
  account: string | null;
  transferRef: string;
  receiver: string;
  date: string;
  receiptPath: string;
  notes: string;
  /** what left the account when it is in another currency than the request */
  paid?: number | null;
  /** bank charge, in the account's currency */
  fee?: number;
}) {
  const r = await supabase.rpc("transfer_request_pay", {
    _key: a.key,
    _id: a.id,
    _method: a.method,
    _account: nullable(a.account),
    _transfer_ref: a.transferRef,
    _receiver: a.receiver,
    _doc_date: a.date,
    _receipt_path: a.receiptPath,
    _notes: a.notes,
    _paid: nullable(a.paid ?? null),
    _fee: a.fee ?? 0,
  });
  if (r.error) fail(r.error, "تعذر تنفيذ التحويل.");
  return r.data as unknown as { id: string; ref: string; fee_ref: string | null };
}

export async function recordRefund(a: {
  key: string;
  id: string;
  account: string;
  method: string;
  transferRef: string;
  date: string;
  notes: string;
  /** what entered the account when it is in another currency than the request */
  received?: number | null;
}) {
  const r = await supabase.rpc("transfer_request_refund_in", {
    _key: a.key,
    _id: a.id,
    _account: a.account,
    _method: a.method,
    _transfer_ref: a.transferRef,
    _doc_date: a.date,
    _notes: a.notes,
    _received: nullable(a.received ?? null),
  });
  if (r.error) fail(r.error, "تعذر تسجيل الاسترداد.");
  return r.data as unknown as { id: string; ref: string };
}

/** Suppliers any employee may pick for a balance request (names only). */
export type PickSupplier = { id: string; name: string; code: string; currency: string };
export function trSuppliersQuery(q: string) {
  return queryOptions({
    queryKey: ["tr", "suppliers", q] as const,
    queryFn: async () => {
      const r = await supabase.rpc("transfer_request_suppliers", { _q: q });
      if (r.error) fail(r.error, "تعذر تحميل الموردين.");
      return (r.data ?? []) as PickSupplier[];
    },
    staleTime: 30_000,
  });
}

/** The saved account a balance request for this supplier goes to (masked for employees). */
export function trSupplierPreviewQuery(party: string | null, currency: string) {
  return queryOptions({
    queryKey: ["tr", "supplier-preview", party, currency] as const,
    queryFn: async () => {
      const r = await supabase.rpc("transfer_request_supplier_preview", {
        _party: party as string,
        _currency: currency,
      });
      if (r.error) fail(r.error, "تعذر تحميل حساب المورد.");
      return r.data as unknown as Pick<DepositPreview, "account">;
    },
    enabled: !!party,
  });
}
