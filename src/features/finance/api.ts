// Phase 4 data access. Every money write is one database function call (document + cash movement +
// allocations succeed or fail together) carrying an idempotency key, so a retried request never
// creates a second document. Reads go through functions that re-check permissions.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { dbErrorMessage, PAGE_SIZE } from "@/features/master-data/model";

type Fns = Database["public"]["Functions"];
export type DocRow = Fns["fin_search_documents"]["Returns"][number];
export type OpenItem = Fns["fin_open_items"]["Returns"][number];
export type BalanceRow = Fns["fin_balances_list"]["Returns"][number];
export type StatementRow = Fns["fin_party_statement"]["Returns"][number];
export type AccountSummary = Fns["fin_cash_account_summary"]["Returns"][number];
export type MovementRow = Fns["fin_account_movements"]["Returns"][number];
export type ReconcileRow = Fns["fin_reconcile"]["Returns"][number];

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback?: string): never {
  throw new Error(dbErrorMessage(error, fallback));
}
/** Optional RPC arguments must be omitted, not sent as undefined. */
function opt<K extends string, V>(key: K, value: V | null | undefined | ""): Partial<Record<K, V>> {
  return value === null || value === undefined || value === ""
    ? {}
    : ({ [key]: value } as Record<K, V>);
}

export const finKeys = {
  all: ["fin"] as const,
  documents: (s: unknown) => ["fin", "documents", s] as const,
  document: (id: string) => ["fin", "document", id] as const,
  accounts: ["fin", "accounts"] as const,
  movements: (s: unknown) => ["fin", "movements", s] as const,
  balances: (s: unknown) => ["fin", "balances", s] as const,
  partyBalances: (id: string) => ["fin", "party-balances", id] as const,
  statement: (s: unknown) => ["fin", "statement", s] as const,
  openItems: (s: unknown) => ["fin", "open-items", s] as const,
  reservation: (id: string) => ["fin", "reservation", id] as const,
  reconcile: ["fin", "reconcile"] as const,
};

export type DocResult = { id: string; ref: string; status: string; duplicate: boolean };
function asResult(data: Json): DocResult {
  return data as unknown as DocResult;
}

// ------------------------------------------------------------------ parties / accounts
export type PartyKind = "customer" | "supplier";
export async function searchParties(q: string, kind: PartyKind) {
  const r = await supabase.rpc("search_parties", {
    _q: q,
    _kind: kind,
    _status: "active",
    _limit: 10,
    _offset: 0,
  });
  if (r.error) fail(r.error, "تعذر البحث.");
  return r.data ?? [];
}

export const accountSummaryQuery = queryOptions({
  queryKey: finKeys.accounts,
  queryFn: async (): Promise<AccountSummary[]> => {
    const r = await supabase.rpc("fin_cash_account_summary");
    if (r.error) fail(r.error, "تعذر تحميل أرصدة الخزائن.");
    return r.data ?? [];
  },
});

/** Transfers recorded into each account that finance hasn't confirmed yet — not in the balance. */
export type AccountPending = {
  account_id: string;
  currency: string;
  amount: number;
  transfers: number;
  oldest: string;
};
export const accountPendingQuery = queryOptions({
  queryKey: [...finKeys.accounts, "pending"] as const,
  queryFn: async (): Promise<Map<string, AccountPending>> => {
    const r = await supabase.rpc("fin_cash_pending");
    if (r.error) fail(r.error, "تعذر تحميل التحويلات اللي مستنية تأكيد.");
    return new Map(
      (r.data ?? []).map((x) => [
        x.account_id,
        { ...x, amount: Number(x.amount), transfers: Number(x.transfers) },
      ]),
    );
  },
});

export const activeAccountsQuery = queryOptions({
  queryKey: ["fin", "active-accounts"] as const,
  queryFn: async () => {
    const r = await supabase
      .from("cash_accounts")
      .select("id,code,name,kind,currency")
      .eq("is_active", true)
      .order("kind")
      .order("name");
    if (r.error) fail(r.error, "تعذر تحميل الخزائن والحسابات.");
    return r.data;
  },
});

export const methodsQuery = queryOptions({
  queryKey: ["fin", "methods"] as const,
  queryFn: async () => {
    const r = await supabase
      .from("payment_methods")
      .select("id,code,name_ar,kind")
      .eq("is_active", true)
      .order("sort_order");
    if (r.error) fail(r.error, "تعذر تحميل طرق الدفع.");
    return r.data;
  },
});

export const currenciesListQuery = queryOptions({
  queryKey: ["fin", "currencies"] as const,
  queryFn: async () => {
    const r = await supabase
      .from("currencies")
      .select("code,name_ar")
      .eq("is_active", true)
      .order("sort_order");
    if (r.error) fail(r.error, "تعذر تحميل العملات.");
    return r.data;
  },
});

// ------------------------------------------------------------------ documents
export type DocSearch = {
  q: string;
  kind: string;
  status: string;
  from: string;
  to: string;
  account?: string;
  party?: string;
  page: number;
};
export function documentsQuery(s: DocSearch) {
  return queryOptions({
    queryKey: finKeys.documents(s),
    queryFn: async () => {
      const r = await supabase.rpc("fin_search_documents", {
        _q: s.q,
        _kind: s.kind,
        _status: s.status,
        ...opt("_from", s.from),
        ...opt("_to", s.to),
        ...opt("_account", s.account),
        ...opt("_party", s.party),
        _limit: PAGE_SIZE,
        _offset: (s.page - 1) * PAGE_SIZE,
      });
      if (r.error) fail(r.error, "تعذر تحميل السندات.");
      const rows = r.data ?? [];
      return { rows, total: rows[0]?.total_count ?? 0 };
    },
  });
}

export type DocDetail = {
  id: string;
  ref: string;
  kind: string;
  status: string;
  party_id: string | null;
  party_name: string | null;
  party_code: string | null;
  supplier_party_id: string | null;
  supplier_name: string | null;
  cash_account_id: string | null;
  account_name: string | null;
  to_account_name: string | null;
  method_name: string | null;
  currency: string;
  amount: number;
  doc_date: string;
  transfer_ref: string;
  counterparty_name: string;
  notes: string;
  reason: string;
  created_at: string;
  created_by_name: string | null;
  posted_at: string | null;
  posted_by_name: string | null;
  allocated: number;
  unallocated: number | null;
  reversal_of: string | null;
  reversal_of_ref: string | null;
  reversed_by: { id: string; ref: string; reason: string; doc_date: string } | null;
  allocations: Array<{
    id: string;
    reservation_id: string;
    reservation_ref: string;
    lead_guest: string;
    side: string;
    amount: number;
    status: string;
    note: string;
    release_reason: string;
    released_at: string | null;
    created_at: string;
    outstanding: number | null;
  }>;
  planned: Array<{
    reservation_id: string;
    reservation_ref: string;
    lead_guest: string;
    amount: number;
  }> | null;
  movements: Array<{ account: string; direction: number; amount: number; date: string }>;
};
export function documentQuery(id: string) {
  return queryOptions({
    queryKey: finKeys.document(id),
    queryFn: async (): Promise<DocDetail> => {
      const r = await supabase.rpc("fin_document_detail", { _doc: id });
      if (r.error) fail(r.error, "تعذر تحميل المستند.");
      return r.data as unknown as DocDetail;
    },
  });
}

export type AllocationInput = { reservation: string; amount: number };

export async function recordReceipt(v: {
  key: string;
  customer: string;
  account: string;
  method: string;
  amount: number;
  date: string;
  transferRef: string;
  counterparty: string;
  notes: string;
  allocations: AllocationInput[];
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_record_receipt", {
    _key: v.key,
    _customer: v.customer,
    _account: v.account,
    _method: v.method,
    _amount: v.amount,
    _doc_date: v.date,
    _transfer_ref: v.transferRef,
    _counterparty: v.counterparty,
    _notes: v.notes,
    _allocations: v.allocations as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ سند القبض.");
  return asResult(r.data);
}

export async function recordSupplierPayment(v: {
  key: string;
  supplier: string;
  account: string;
  method: string;
  amount: number;
  date: string;
  transferRef: string;
  counterparty: string;
  notes: string;
  allocations: AllocationInput[];
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_record_supplier_payment", {
    _key: v.key,
    _supplier: v.supplier,
    _account: v.account,
    _method: v.method,
    _amount: v.amount,
    _doc_date: v.date,
    _transfer_ref: v.transferRef,
    _counterparty: v.counterparty,
    _notes: v.notes,
    _allocations: v.allocations as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ سند الصرف.");
  return asResult(r.data);
}

export async function requestSupplierPayment(v: {
  key: string;
  supplier: string;
  currency: string;
  amount: number;
  notes: string;
  allocations: AllocationInput[];
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_request_supplier_payment", {
    _key: v.key,
    _supplier: v.supplier,
    _currency: v.currency,
    _amount: v.amount,
    _notes: v.notes,
    _allocations: v.allocations as unknown as Json,
  });
  if (r.error) fail(r.error, "تعذر حفظ طلب الصرف.");
  return asResult(r.data);
}

export async function postSupplierPayment(v: {
  doc: string;
  account: string;
  method: string;
  date: string;
  transferRef: string;
  counterparty: string;
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_post_supplier_payment", {
    _doc: v.doc,
    _account: v.account,
    _method: v.method,
    _doc_date: v.date,
    _transfer_ref: v.transferRef,
    _counterparty: v.counterparty,
  });
  if (r.error) fail(r.error, "تعذر صرف الطلب.");
  return asResult(r.data);
}

export async function cancelDraft(doc: string, reason: string) {
  const r = await supabase.rpc("fin_cancel_draft", { _doc: doc, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء الطلب.");
}

export async function recordRefund(v: {
  key: string;
  side: PartyKind;
  party: string;
  account: string;
  method: string;
  amount: number;
  date: string;
  transferRef: string;
  counterparty: string;
  notes: string;
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_record_refund", {
    _key: v.key,
    _side: v.side,
    _party: v.party,
    _account: v.account,
    _method: v.method,
    _amount: v.amount,
    _doc_date: v.date,
    _transfer_ref: v.transferRef,
    _counterparty: v.counterparty,
    _notes: v.notes,
  });
  if (r.error) fail(r.error, "تعذر حفظ الرد.");
  return asResult(r.data);
}

export async function recordDirectPayment(v: {
  key: string;
  customer: string;
  supplier: string;
  reservation: string;
  currency: string;
  amount: number;
  date: string;
  method: string;
  transferRef: string;
  counterparty: string;
  notes: string;
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_record_direct_payment", {
    _key: v.key,
    _customer: v.customer,
    _supplier: v.supplier,
    _reservation: v.reservation,
    _currency: v.currency,
    _amount: v.amount,
    _doc_date: v.date,
    ...opt("_method", v.method),
    _transfer_ref: v.transferRef,
    _counterparty: v.counterparty,
    _notes: v.notes,
  });
  if (r.error) fail(r.error, "تعذر حفظ الدفع المباشر.");
  return asResult(r.data);
}

export async function accountTransfer(v: {
  key: string;
  from: string;
  to: string;
  amount: number;
  date: string;
  transferRef: string;
  notes: string;
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_account_transfer", {
    _key: v.key,
    _from: v.from,
    _to: v.to,
    _amount: v.amount,
    _doc_date: v.date,
    _transfer_ref: v.transferRef,
    _notes: v.notes,
  });
  if (r.error) fail(r.error, "تعذر حفظ التحويل.");
  return asResult(r.data);
}

export async function openingBalance(v: {
  key: string;
  account: string;
  amount: number;
  date: string;
  notes: string;
}): Promise<DocResult> {
  const r = await supabase.rpc("fin_opening_balance", {
    _key: v.key,
    _account: v.account,
    _amount: v.amount,
    _doc_date: v.date,
    _notes: v.notes,
  });
  if (r.error) fail(r.error, "تعذر حفظ الرصيد الافتتاحي.");
  return asResult(r.data);
}

export async function allocate(doc: string, reservation: string, amount: number, note: string) {
  const r = await supabase.rpc("fin_allocate", {
    _doc: doc,
    _reservation: reservation,
    _amount: amount,
    _note: note,
  });
  if (r.error) fail(r.error, "تعذر التخصيص.");
}

export async function releaseAllocation(id: string, reason: string) {
  const r = await supabase.rpc("fin_release_allocation", { _allocation: id, _reason: reason });
  if (r.error) fail(r.error, "تعذر إلغاء التخصيص.");
}

export async function reverseDocument(
  key: string,
  doc: string,
  reason: string,
): Promise<DocResult> {
  const r = await supabase.rpc("fin_reverse", { _key: key, _doc: doc, _reason: reason });
  if (r.error) fail(r.error, "تعذر عكس المستند.");
  return asResult(r.data);
}

// ------------------------------------------------------------------ allocation candidates
export function openItemsQuery(
  side: "customer" | "supplier" | "direct",
  party: string,
  currency: string,
  supplier?: string,
) {
  return queryOptions({
    queryKey: finKeys.openItems({ side, party, currency, supplier }),
    queryFn: async (): Promise<OpenItem[]> => {
      const r = await supabase.rpc("fin_open_items", {
        _side: side,
        _party: party,
        _currency: currency,
        ...opt("_supplier", supplier),
      });
      if (r.error) fail(r.error, "تعذر تحميل الحجوزات المستحقة.");
      return r.data ?? [];
    },
    enabled: Boolean(party && currency && (side !== "direct" || supplier)),
  });
}

// ------------------------------------------------------------------ balances / statements
export type ReservationPayments = {
  reservation_status: string;
  customer: Array<{
    currency: string;
    due: number;
    paid: number;
    outstanding: number;
    status: string;
  }> | null;
  allocations: Array<{
    id: string;
    document_id: string;
    ref: string;
    kind: string;
    doc_date: string;
    side: string;
    amount: number;
    currency: string;
    status: string;
    release_reason: string;
    supplier: string | null;
    transfer_ref: string;
    created_at: string;
  }> | null;
  suppliers: Array<{
    supplier_id: string;
    supplier: string;
    currency: string;
    due: number | null;
    paid: number;
    outstanding: number | null;
    cost_pending: boolean;
  }> | null;
};
export function reservationPaymentsQuery(id: string) {
  return queryOptions({
    queryKey: finKeys.reservation(id),
    queryFn: async (): Promise<ReservationPayments> => {
      const r = await supabase.rpc("fin_reservation_summary", { _reservation: id });
      if (r.error) fail(r.error, "تعذر تحميل حالة السداد.");
      return r.data as unknown as ReservationPayments;
    },
  });
}

export function balancesQuery(side: PartyKind, q: string, onlyOpen: boolean) {
  return queryOptions({
    queryKey: finKeys.balances({ side, q, onlyOpen }),
    queryFn: async (): Promise<BalanceRow[]> => {
      const r = await supabase.rpc("fin_balances_list", {
        _side: side,
        _q: q,
        _only_open: onlyOpen,
      });
      if (r.error) fail(r.error, "تعذر تحميل الأرصدة.");
      return r.data ?? [];
    },
  });
}

export type PartyBalances = {
  customer: Array<{
    currency: string;
    charged: number;
    received: number;
    allocated: number;
    unallocated_credit: number;
    refunded: number;
    remaining: number;
    net_balance: number;
    /** he will pay the hotel / supplier directly (planned): not owed to us (owner 2026-11-29) */
    at_supplier?: number;
  }>;
  supplier: Array<{
    currency: string;
    owed: number;
    pending_cost_lines: number;
    paid: number;
    allocated: number;
    unallocated_advance: number;
    refunded: number;
    remaining: number;
    net_balance: number;
    /** the hotel / supplier collects this from the customer directly (planned): not ours to pay */
    at_supplier?: number;
  }> | null;
};
export function partyBalancesQuery(id: string) {
  return queryOptions({
    queryKey: finKeys.partyBalances(id),
    queryFn: async (): Promise<PartyBalances> => {
      const r = await supabase.rpc("fin_party_balances", { _party: id });
      if (r.error) fail(r.error, "تعذر تحميل الرصيد.");
      return r.data as unknown as PartyBalances;
    },
    enabled: Boolean(id),
  });
}

export function statementQuery(s: {
  party: string;
  side: PartyKind;
  currency: string;
  from: string;
  to: string;
}) {
  return queryOptions({
    queryKey: finKeys.statement(s),
    queryFn: async (): Promise<StatementRow[]> => {
      const r = await supabase.rpc("fin_party_statement", {
        _party: s.party,
        _side: s.side,
        _currency: s.currency,
        ...opt("_from", s.from),
        ...opt("_to", s.to),
      });
      if (r.error) fail(r.error, "تعذر تحميل كشف الحساب.");
      return r.data ?? [];
    },
    enabled: Boolean(s.party && s.currency),
  });
}

export function movementsQuery(s: { account: string; from: string; to: string; page: number }) {
  return queryOptions({
    queryKey: finKeys.movements(s),
    queryFn: async () => {
      const r = await supabase.rpc("fin_account_movements", {
        _account: s.account,
        ...opt("_from", s.from),
        ...opt("_to", s.to),
        _limit: 50,
        _offset: (s.page - 1) * 50,
      });
      if (r.error) fail(r.error, "تعذر تحميل حركة الحساب.");
      const rows = r.data ?? [];
      return { rows, total: rows[0]?.total_count ?? 0 };
    },
    enabled: Boolean(s.account),
  });
}

/** «أرصدة الخزائن»: money in / out and movements per account in a period and the one before (`fin_cash_period`). */
export type CashPeriod = {
  account_id: string;
  inflow: number;
  outflow: number;
  movements: number;
  prev_inflow: number;
  prev_outflow: number;
  prev_movements: number;
};
export function cashPeriodQuery(from: string, to: string) {
  return queryOptions({
    queryKey: [...finKeys.accounts, "period", from, to] as const,
    queryFn: async (): Promise<Map<string, CashPeriod>> => {
      const r = await supabase.rpc(
        "fin_cash_period" as never,
        { _from: from || null, _to: to || null } as never,
      );
      if (r.error) fail(r.error, "تعذر تحميل حركة الفترة.");
      const rows = (r.data as unknown as CashPeriod[] | null) ?? [];
      return new Map(
        rows.map((x) => [
          x.account_id,
          {
            account_id: x.account_id,
            inflow: Number(x.inflow),
            outflow: Number(x.outflow),
            movements: Number(x.movements),
            prev_inflow: Number(x.prev_inflow),
            prev_outflow: Number(x.prev_outflow),
            prev_movements: Number(x.prev_movements),
          },
        ]),
      );
    },
  });
}

/** One page of an account's movements, any page size (`fin_account_movements`, ≤ 200 a call). */
export function movementsPageQuery(s: {
  account: string;
  from: string;
  to: string;
  page: number;
  size: number;
}) {
  return queryOptions({
    queryKey: finKeys.movements(s),
    queryFn: async () => {
      const r = await supabase.rpc("fin_account_movements", {
        _account: s.account,
        ...opt("_from", s.from),
        ...opt("_to", s.to),
        _limit: s.size,
        _offset: (s.page - 1) * s.size,
      });
      if (r.error) fail(r.error, "تعذر تحميل حركة الحساب.");
      const rows = r.data ?? [];
      return { rows, total: Number(rows[0]?.total_count ?? 0) };
    },
    enabled: Boolean(s.account),
  });
}

/** Every movement of an account in a period (export / print), 200 at a time. */
export async function allMovements(
  account: string,
  from: string,
  to: string,
): Promise<MovementRow[]> {
  const out: MovementRow[] = [];
  for (let off = 0; off < 20000; off += 200) {
    const r = await supabase.rpc("fin_account_movements", {
      _account: account,
      ...opt("_from", from),
      ...opt("_to", to),
      _limit: 200,
      _offset: off,
    });
    if (r.error) fail(r.error, "تعذر تحميل حركة الحساب.");
    const rows = r.data ?? [];
    out.push(...rows);
    if (rows.length < 200) break;
  }
  return out;
}

export const reconcileQuery = queryOptions({
  queryKey: finKeys.reconcile,
  queryFn: async (): Promise<ReconcileRow[]> => {
    const r = await supabase.rpc("fin_reconcile");
    if (r.error) fail(r.error, "تعذر تشغيل المطابقة.");
    return r.data ?? [];
  },
});
