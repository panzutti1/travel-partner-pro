// «العهدة» (owner 2026-12-02): reads and writes. Every rule lives in the database (ops_private.custody_*); the screens
// only ask. Receipts: private bucket «custody-receipts» at {custody_id}/….
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

export type CustodyStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "cancelled"
  | "open"
  | "settled"
  | "to_salary"
  | "written_off";

export type CustodyItem = {
  id: string;
  kind: "expense" | "return";
  amount: number;
  item_date: string;
  category: "" | "mission" | "purchase" | "other";
  description: string;
  receipt_path: string;
  no_receipt_reason: string;
  cash_account: string | null;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
};

export type CustodyEvent = { action: string; details: Record<string, unknown>; by: string | null; at: string };

export type Custody = {
  id: string;
  ref: string;
  user_id: string;
  user_name: string | null;
  amount: number;
  currency: string;
  purpose: string;
  due_on: string;
  given_on: string | null;
  status: CustodyStatus;
  overdue: boolean;
  request_ref: string | null;
  request_status: string | null;
  document_ref: string | null;
  spent: number;
  returned: number;
  pending: number;
  pending_count: number;
  left: number;
  closed_at: string | null;
  close_note: string;
  created_at: string;
  items?: CustodyItem[] | null;
  events?: CustodyEvent[] | null;
};

const rpc = (name: string, args?: Record<string, unknown>) =>
  supabase.rpc(name as never, args as never) as unknown as Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;

function fail(e: { message: string }, fallback: string): never {
  throw new Error(dbErrorMessage(e as never, fallback));
}

const num = (v: unknown) => Number(v ?? 0);
export function readCustody(x: Custody): Custody {
  return {
    ...x,
    amount: num(x.amount),
    spent: num(x.spent),
    returned: num(x.returned),
    pending: num(x.pending),
    pending_count: num(x.pending_count),
    left: num(x.left),
    items: x.items?.map((i) => ({ ...i, amount: num(i.amount) })) ?? null,
  };
}

export const custodyKeys = { all: ["custody"] as const };

export const myCustodiesQuery = queryOptions({
  queryKey: [...custodyKeys.all, "mine"] as const,
  queryFn: async () => {
    const r = await rpc("my_custodies");
    if (r.error) fail(r.error, "تعذر تحميل عهدك.");
    return ((r.data as Custody[] | null) ?? []).map(readCustody);
  },
  staleTime: 60_000,
});

export const custodiesBoardQuery = queryOptions({
  queryKey: [...custodyKeys.all, "board"] as const,
  queryFn: async () => {
    const r = await rpc("custodies_board");
    if (r.error) fail(r.error, "تعذر تحميل العهد.");
    return ((r.data as Custody[] | null) ?? []).map(readCustody);
  },
});

export function custodyDetailQuery(id: string) {
  return queryOptions({
    queryKey: [...custodyKeys.all, "detail", id] as const,
    queryFn: async () => {
      const r = await rpc("custody_detail", { _id: id });
      if (r.error) fail(r.error, "تعذر تحميل العهدة.");
      return readCustody(r.data as Custody);
    },
    enabled: !!id,
  });
}

export async function requestCustody(a: {
  amount: number;
  purpose: string;
  dueOn: string;
  sourceKind: "bank" | "cashbox";
  sourceAccount: string | null;
  payeeBank: string;
  payeeAccount: string;
}) {
  const r = await rpc("custody_request", {
    _amount: a.amount,
    _purpose: a.purpose,
    _due_on: a.dueOn,
    _source_kind: a.sourceKind,
    _source_account: a.sourceAccount,
    _payee_bank: a.payeeBank,
    _payee_account: a.payeeAccount,
  });
  if (r.error) fail(r.error, "تعذر إرسال طلب العهدة.");
  return r.data as { id: string; ref: string; custody_id: string };
}

export async function addCustodyItem(a: {
  custody: string;
  kind: "expense" | "return";
  amount: number;
  date: string;
  category: string;
  description: string;
  receiptPath: string;
  noReceiptReason: string;
  cashAccount: string | null;
}) {
  const r = await rpc("custody_item_add", {
    _custody: a.custody,
    _kind: a.kind,
    _amount: a.amount,
    _date: a.date,
    _category: a.category,
    _description: a.description,
    _receipt_path: a.receiptPath,
    _no_receipt_reason: a.noReceiptReason,
    _cash_account: a.cashAccount,
  });
  if (r.error) fail(r.error, "تعذر حفظ البند.");
}

export async function withdrawCustodyItem(id: string) {
  const r = await rpc("custody_item_withdraw", { _item: id });
  if (r.error) fail(r.error, "تعذر سحب البند.");
}

export async function reviewCustodyItem(id: string, approve: boolean, note: string) {
  const r = await rpc("custody_item_review", { _item: id, _approve: approve, _note: note });
  if (r.error) fail(r.error, "تعذر حفظ المراجعة.");
}

export async function decideCustody(a: {
  custody: string;
  action: "extend" | "to_salary" | "write_off";
  dueOn?: string | null;
  installment?: number | null;
  note: string;
}) {
  const r = await rpc("custody_decide", {
    _custody: a.custody,
    _action: a.action,
    _due_on: a.dueOn ?? null,
    _installment: a.installment ?? null,
    _note: a.note,
  });
  if (r.error) fail(r.error, "تعذر حفظ القرار.");
}

export async function uploadCustodyReceipt(custody: string, file: File): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new Error("الملف أكبر من 10 ميجا");
  const ext =
    file.type === "application/pdf"
      ? "pdf"
      : file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
  const path = `${custody}/receipt-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("custody-receipts")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع الفاتورة: ${up.error.message}`);
  return path;
}

export async function custodyReceiptUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("custody-receipts").createSignedUrl(path, 300);
  if (r.error || !r.data) throw new Error("تعذر فتح الفاتورة");
  return r.data.signedUrl;
}
