// «الشيكات» (owner 2026-11-30): customers' cheques — register (employee) → finance confirms (في الحافظة) →
// deposit (early only with the GM's approval) → cleared (one ordinary receipt, the debt goes down) or bounced (the GM
// decides). Every write is an `ops_private` function behind a `public.cheque*` wrapper; the server checks everything.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const num = (v: unknown) => Number(v ?? 0) || 0;

export type ChequeStatus =
  | "registered"
  | "in_hand"
  | "deposited"
  | "endorsed"
  | "cleared"
  | "bounced"
  | "legal"
  | "returned"
  | "cancelled";
export type ChequeAlert =
  | "to_confirm"
  | "bounced"
  | "early_pending"
  | "expiring"
  | "deposit_now"
  | "deposit_soon"
  | "not_cleared";
export type Decision = "redeposit" | "replace" | "cash" | "legal";

export type Cheque = {
  id: string;
  ref: string;
  batch_id: string;
  party_id: string;
  party: string;
  reservation_id: string | null;
  booking: string | null;
  currency: string;
  amount: number;
  cheque_no: string;
  bank: string;
  drawer: string;
  due_date: string;
  crossed: boolean;
  image: string | null;
  status: ChequeStatus;
  status_note: string | null;
  account_id: string | null;
  account: string | null;
  deposited_on: string | null;
  cleared_on: string | null;
  receipt: string | null;
  early_status: "pending" | "approved" | "rejected" | null;
  early_reason: string | null;
  early_note: string | null;
  early_by: string | null;
  early_at: string | null;
  bounce_count: number;
  bounced_on: string | null;
  bounce_reason: string | null;
  /** bounce charges put on the customer so far, and whether the last bounce has none yet */
  bounce_fee: number;
  fee_due: boolean;
  decision: Decision | null;
  decision_note: string | null;
  decided_at: string | null;
  replaces: string | null;
  replaced_by: string | null;
  by: string | null;
  at: string;
  mine: boolean;
  plan_status: "pending" | "made" | "skipped";
  plan_note: string;
  /** when finance confirmed the batch (the cheques' receipt date) */
  batch_at: string | null;
  days: number;
  alert: ChequeAlert | null;
};

export type ChequeEvent = {
  event: string;
  note: string;
  details: Record<string, unknown>;
  at: string;
  by: string | null;
};
export type SummaryRow = {
  status: ChequeStatus;
  currency: string;
  count: number;
  amount: number;
  week: number | null;
};

export const chqKeys = {
  all: ["chq"] as const,
  list: (status: string, party: string, q: string) => ["chq", "list", status, party, q] as const,
  events: (id: string) => ["chq", "events", id] as const,
  summary: ["chq", "summary"] as const,
  gm: ["chq", "gm"] as const,
};

const clean = (c: Cheque): Cheque => ({
  ...c,
  amount: num(c.amount),
  days: num(c.days),
  bounce_count: num(c.bounce_count),
  bounce_fee: num(c.bounce_fee),
  fee_due: !!c.fee_due,
  batch_at: c.batch_at ?? null,
});

export function chequesQuery(status = "", party = "", q = "") {
  return queryOptions({
    queryKey: chqKeys.list(status, party, q),
    queryFn: async (): Promise<Cheque[]> => {
      const r = await supabase.rpc(
        "cheques_list" as never,
        { _status: status, _party: party || null, _q: q } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل الشيكات.");
      return ((r.data as unknown as Cheque[] | null) ?? []).map(clean);
    },
  });
}

export const chequesGmQuery = queryOptions({
  queryKey: chqKeys.gm,
  queryFn: async (): Promise<Cheque[]> => {
    const r = await supabase.rpc("cheques_gm_queue" as never);
    if (r.error) fail(r.error, "تعذر تحميل الشيكات.");
    return ((r.data as unknown as Cheque[] | null) ?? []).map(clean);
  },
});

export const chequesSummaryQuery = queryOptions({
  queryKey: chqKeys.summary,
  queryFn: async (): Promise<SummaryRow[]> => {
    const r = await supabase.rpc("cheques_summary" as never);
    if (r.error) fail(r.error, "تعذر تحميل ملخص الشيكات.");
    return ((r.data as unknown as SummaryRow[] | null) ?? []).map((x) => ({
      ...x,
      count: num(x.count),
      amount: num(x.amount),
      week: x.week == null ? null : num(x.week),
    }));
  },
});

export function chequeEventsQuery(id: string) {
  return queryOptions({
    queryKey: chqKeys.events(id),
    queryFn: async (): Promise<ChequeEvent[]> => {
      const r = await supabase.rpc("cheque_events" as never, { _id: id } as never);
      if (r.error) fail(r.error, "تعذر تحميل سجل الشيك.");
      return (r.data as unknown as ChequeEvent[] | null) ?? [];
    },
  });
}

async function call<T = unknown>(
  fn: string,
  args: Record<string, unknown>,
  fallback: string,
): Promise<T> {
  const r = await supabase.rpc(fn as never, args as never);
  if (r.error) fail(r.error, fallback);
  return r.data as unknown as T;
}

export type NewCheque = {
  no: string;
  bank: string;
  drawer: string;
  amount: number;
  date: string;
  crossed: boolean;
  image: string | null;
};

export const registerCheques = (a: {
  party: string;
  reservation: string | null;
  currency: string;
  items: NewCheque[];
  restDate: string | null;
  restWay: "transfer" | "cash" | null;
  note: string;
  replaces: string | null;
}) =>
  call<{ batch: string; count: number; total: number; refs: string[] }>(
    "cheques_register",
    {
      _party: a.party,
      _reservation: a.reservation,
      _currency: a.currency,
      _items: a.items,
      _rest_date: a.restDate,
      _rest_way: a.restWay,
      _note: a.note,
      _replaces: a.replaces,
    },
    "تعذر تسجيل الشيكات.",
  );
export const confirmCheques = (batch: string, ok: boolean, note: string) =>
  call<{ count: number; plan_status: string; plan_note: string }>(
    "cheques_confirm",
    { _batch: batch, _ok: ok, _note: note },
    "تعذر تأكيد الاستلام.",
  );
export const cancelCheque = (id: string, note: string) =>
  call("cheque_cancel", { _id: id, _note: note }, "تعذر إلغاء الشيك.");
export const requestEarly = (id: string, reason: string) =>
  call("cheque_request_early", { _id: id, _reason: reason }, "تعذر إرسال الطلب.");
export const decideEarly = (id: string, approve: boolean, note: string) =>
  call("cheque_decide_early", { _id: id, _approve: approve, _note: note }, "تعذر حفظ القرار.");
export const depositCheque = (id: string, account: string, date: string | null) =>
  call("cheque_deposit", { _id: id, _account: account, _date: date }, "تعذر تسجيل الإيداع.");
export const clearCheque = (id: string, date: string | null) =>
  call<{ document: string; amount: number }>(
    "cheque_clear",
    { _id: id, _date: date },
    "تعذر تسجيل الصرف.",
  );
export const bounceCheque = (id: string, reason: string, date: string | null) =>
  call("cheque_bounce", { _id: id, _reason: reason, _date: date }, "تعذر تسجيل الارتداد.");
export const decideBounce = (id: string, decision: Decision, note: string) =>
  call("cheque_decide_bounce", { _id: id, _decision: decision, _note: note }, "تعذر حفظ القرار.");
/** GM: the bank's bounce charges on the customer (an ordinary «إضافة على حساب العميل»), once per bounce. */
export const chargeBounceFee = (id: string, amount: number, note: string) =>
  call<{ fee: number; again: boolean }>(
    "cheque_bounce_fee",
    { _id: id, _amount: amount, _note: note },
    "تعذر تحميل المصاريف.",
  );
export const returnCheque = (id: string, note: string) =>
  call("cheque_return", { _id: id, _note: note }, "تعذر تسجيل رجوع الشيك.");

/** The cheque's photo in the private bucket `cheque-images/{party}/…`. */
export async function uploadChequeImage(party: string, file: File): Promise<string> {
  const ext =
    file.type === "application/pdf"
      ? "pdf"
      : file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
  const path = `${party}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("cheque-images")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع صورة الشيك: ${up.error.message}`);
  return path;
}

export async function chequeImageUrl(path: string): Promise<string> {
  const r = await supabase.storage.from("cheque-images").createSignedUrl(path, 300);
  if (r.error || !r.data) throw new Error("تعذر فتح صورة الشيك");
  return r.data.signedUrl;
}
