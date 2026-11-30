// «الشيكات» phase 2 (owner 2026-11-30): our cheques to suppliers, our cheque books, endorsing a customer's cheque.
// Every write is an `ops_private` function behind a `public.*` wrapper; the server checks everything again.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}
const num = (v: unknown) => Number(v ?? 0) || 0;

async function call<T = unknown>(
  fn: string,
  args: Record<string, unknown>,
  fallback: string,
): Promise<T> {
  const r = await supabase.rpc(fn as never, args as never);
  if (r.error) fail(r.error, fallback);
  return r.data as unknown as T;
}

export type SupplierChequeStatus =
  | "pending"
  | "issued"
  | "cleared"
  | "bounced"
  | "cancelled"
  | "rejected";
export type SupplierCheque = {
  id: string;
  ref: string;
  kind: "own" | "endorsed";
  party_id: string;
  party: string;
  reservation_id: string | null;
  booking: string | null;
  currency: string;
  amount: number;
  account_id: string | null;
  account: string | null;
  book_id: string | null;
  cheque_no: string;
  bank: string;
  due_date: string;
  payee: string;
  customer_cheque_id: string | null;
  customer_cheque: string | null;
  customer: string | null;
  note: string;
  status: SupplierChequeStatus;
  status_note: string | null;
  decision_note: string | null;
  decided_at: string | null;
  cleared_on: string | null;
  document: string | null;
  by: string | null;
  at: string;
  /** how many times it bounced, the last bounce and the GM's decision on it (2026-12-01) */
  bounce_count: number;
  bounced_on: string | null;
  bounce_way: BounceWay | null;
  bounce_note: string | null;
  days: number;
  alert: "to_approve" | "fund_it" | "bounced" | null;
};

/** The GM's decision on OUR bounced cheque (owner 2026-12-01): present it again, replace it, pay by transfer, close. */
export type BounceWay = "represent" | "replace" | "transfer" | "close";

export type ChequeBook = {
  id: string;
  account_id: string;
  account: string;
  currency: string;
  first: string;
  last: string;
  leaves: number;
  status: "active" | "closed";
  note: string;
  used: number;
  voided: number;
  voids: { leaf: string; reason: string; at: string }[];
  next: string | null;
  balance: number;
  outstanding: number;
};

export type SupplierTarget = {
  reservation: string;
  ref: string;
  currency: string;
  owed: number;
  room: number;
};

export const scqKeys = {
  all: ["scq"] as const,
  list: (status: string, party: string, q: string) => ["scq", "list", status, party, q] as const,
  books: ["scq", "books"] as const,
  gm: ["scq", "gm"] as const,
  targets: (party: string) => ["scq", "targets", party] as const,
};

const clean = (s: SupplierCheque): SupplierCheque => ({
  ...s,
  amount: num(s.amount),
  days: num(s.days),
  bounce_count: num(s.bounce_count),
  bounced_on: s.bounced_on ?? null,
  bounce_way: s.bounce_way ?? null,
  bounce_note: s.bounce_note ?? null,
});

export function supplierChequesQuery(status = "", party = "", q = "") {
  return queryOptions({
    queryKey: scqKeys.list(status, party, q),
    queryFn: async () =>
      (
        (await call<SupplierCheque[] | null>(
          "supplier_cheques_list",
          { _status: status, _party: party || null, _q: q },
          "تعذر تحميل شيكات الموردين.",
        )) ?? []
      ).map(clean),
  });
}

export const supplierChequesGmQuery = queryOptions({
  queryKey: scqKeys.gm,
  queryFn: async () =>
    (
      (await call<SupplierCheque[] | null>(
        "supplier_cheques_gm_queue",
        {},
        "تعذر تحميل شيكات الموردين.",
      )) ?? []
    ).map(clean),
});

export const chequeBooksQuery = queryOptions({
  queryKey: scqKeys.books,
  queryFn: async () =>
    (
      (await call<ChequeBook[] | null>("cheque_books_list", {}, "تعذر تحميل دفاتر الشيكات.")) ?? []
    ).map((b) => ({
      ...b,
      leaves: num(b.leaves),
      used: num(b.used),
      voided: num(b.voided),
      balance: num(b.balance),
      outstanding: num(b.outstanding),
      voids: b.voids ?? [],
    })),
});

export function supplierTargetsQuery(party: string) {
  return queryOptions({
    queryKey: scqKeys.targets(party),
    enabled: !!party,
    queryFn: async () => {
      const r = await call<
        { name: string; items: SupplierTarget[]; whole?: Record<string, number> } | []
      >("supplier_cheque_targets", { _party: party }, "تعذر تحميل اللي علينا للمورد.");
      const items = Array.isArray(r) ? [] : (r.items ?? []);
      const whole = Array.isArray(r) ? {} : (r.whole ?? {});
      return {
        items: items.map((x) => ({ ...x, owed: num(x.owed), room: num(x.room) })),
        /** what may still be paid by cheque on his whole account, per currency */
        whole: Object.fromEntries(Object.entries(whole).map(([k, v]) => [k, num(v)])) as Record<
          string,
          number
        >,
      };
    },
  });
}

/** Suppliers by name / code / phone (the dialogs' picker). */
export async function findSuppliers(q: string) {
  const r = await supabase.rpc("search_parties", {
    _q: q,
    _kind: "all",
    _status: "all",
    _limit: 12,
    _offset: 0,
  } as never);
  if (r.error) fail(r.error, "تعذر البحث.");
  return (
    (r.data ?? []) as unknown as {
      id: string;
      name: string;
      code: string;
      is_supplier: boolean;
      phone: string | null;
    }[]
  )
    .filter((p) => p.is_supplier)
    .map((p) => ({ id: p.id, name: p.name, code: p.code, phone: p.phone ?? "" }));
}

export const addChequeBook = (account: string, first: string, last: string, note: string) =>
  call<{ id: string; leaves: number }>(
    "cheque_book_add",
    { _account: account, _first: first, _last: last, _note: note },
    "تعذر تسجيل الدفتر.",
  );
export const closeChequeBook = (book: string, note: string) =>
  call("cheque_book_close", { _book: book, _note: note }, "تعذر قفل الدفتر.");
export const voidLeaf = (book: string, leaf: string, reason: string) =>
  call("cheque_leaf_void", { _book: book, _leaf: leaf, _reason: reason }, "تعذر إلغاء الورقة.");

export const issueSupplierCheque = (a: {
  party: string;
  reservation: string | null;
  book: string;
  leaf: string;
  amount: number;
  due: string;
  payee: string;
  note: string;
}) =>
  call<{ id: string; ref: string; cheque_no: string }>(
    "supplier_cheque_issue",
    {
      _party: a.party,
      _reservation: a.reservation,
      _book: a.book,
      _leaf: a.leaf || null,
      _amount: a.amount,
      _due: a.due,
      _payee: a.payee,
      _note: a.note,
    },
    "تعذر كتابة الشيك.",
  );
export const endorseCheque = (
  cheque: string,
  party: string,
  reservation: string | null,
  note: string,
) =>
  call<{ id: string; ref: string }>(
    "supplier_cheque_endorse",
    { _customer_cheque: cheque, _party: party, _reservation: reservation, _note: note },
    "تعذر التظهير.",
  );
export const decideSupplierCheque = (id: string, approve: boolean, note: string) =>
  call("supplier_cheque_decide", { _id: id, _approve: approve, _note: note }, "تعذر حفظ القرار.");
export const clearSupplierCheque = (id: string, date: string | null) =>
  call<{ document: string; receipt: string | null }>(
    "supplier_cheque_clear",
    { _id: id, _date: date },
    "تعذر تسجيل الصرف.",
  );
export const bounceSupplierCheque = (id: string, reason: string, date: string | null) =>
  call("supplier_cheque_bounce", { _id: id, _reason: reason, _date: date }, "تعذر تسجيل الارتداد.");
export const cancelSupplierCheque = (id: string, reason: string) =>
  call("supplier_cheque_cancel", { _id: id, _reason: reason }, "تعذر إلغاء الشيك.");
export const decideSupplierBounce = (
  id: string,
  way: BounceWay,
  due: string | null,
  note: string,
) =>
  call(
    "supplier_cheque_bounce_decide",
    { _id: id, _way: way, _due: due, _note: note },
    "تعذر حفظ القرار.",
  );
