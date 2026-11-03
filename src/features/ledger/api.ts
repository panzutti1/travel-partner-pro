// The books («الدفاتر»): reads and writes. Every read brings the books up to date on the server first
// (new receipts, payments and bookings that started become entries).
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { Account, LedgerLine, PartySplit, ProfitRow, TbRow } from "./model";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

// Generated RPC types mark nullable args as required strings; null is accepted by the database.
const nul = <T>(v: T | null | undefined) => (v ?? null) as unknown as T & string;

export type EntryLine = {
  account_id: string;
  code: string;
  name: string;
  party_id: string | null;
  party_name: string | null;
  currency: string;
  debit: number;
  credit: number;
  memo: string;
  /** value in pounds */
  base_debit: number;
  base_credit: number;
  fx_rate: number | null;
  /** set on revaluation lines: the currency they re-value */
  fx_currency: string | null;
};
export type Entry = {
  id: string;
  ref: string;
  entry_date: string;
  source: "document" | "recognition" | "manual" | string;
  memo: string;
  document_id: string | null;
  document_ref: string | null;
  reservation_id: string | null;
  reservation_ref: string | null;
  reversal_of: string | null;
  reversed_by: string | null;
  created_at: string;
  created_by_name: string | null;
  lines: EntryLine[];
  total: number;
};

export const ledgerKeys = {
  all: ["ledger"] as const,
  accounts: (to: string, cur: string) => ["ledger", "accounts", to, cur] as const,
  trial: (from: string, to: string, cur: string) => ["ledger", "trial", from, to, cur] as const,
  monthly: (from: string, to: string, cur: string) => ["ledger", "monthly", from, to, cur] as const,
  split: (to: string, cur: string) => ["ledger", "split", to, cur] as const,
  entries: (f: EntryFilter) => ["ledger", "entries", f] as const,
  lines: (f: LinesFilter) => ["ledger", "lines", f] as const,
  profit: (from: string, to: string) => ["ledger", "profit", from, to] as const,
  settings: ["ledger", "settings"] as const,
};

const num = (v: unknown) => Number(v ?? 0) || 0;

export function accountsQuery(to = "", currency = "EGP") {
  return queryOptions({
    queryKey: ledgerKeys.accounts(to, currency),
    queryFn: async (): Promise<Account[]> => {
      const r = await supabase.rpc("ledger_accounts_list", {
        _to: nul(to || null),
        _currency: currency,
      });
      if (r.error) fail(r.error, "تعذر تحميل دليل الحسابات.");
      return (r.data ?? []).map((a) => ({ ...a, balance: num(a.balance), lines: num(a.lines) }));
    },
    placeholderData: (prev) => prev,
  });
}

export function trialQuery(from: string, to: string, currency = "EGP") {
  return queryOptions({
    queryKey: ledgerKeys.trial(from, to, currency),
    queryFn: async (): Promise<TbRow[]> => {
      const r = await supabase.rpc("ledger_trial_balance", {
        _from: nul(from || null),
        _to: nul(to || null),
        _currency: currency,
      });
      if (r.error) fail(r.error, "تعذر تحميل ميزان المراجعة.");
      return (r.data ?? []).map((x) => ({
        account_id: x.account_id,
        opening: num(x.opening),
        debit: num(x.debit),
        credit: num(x.credit),
        closing: num(x.closing),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export function monthlyQuery(from: string, to: string, currency = "EGP") {
  return queryOptions({
    queryKey: ledgerKeys.monthly(from, to, currency),
    queryFn: async () => {
      const r = await supabase.rpc("ledger_monthly", { _from: from, _to: to, _currency: currency });
      if (r.error) fail(r.error, "تعذر تحميل قائمة الدخل.");
      return (r.data ?? []).map((x) => ({
        account_id: x.account_id,
        month: x.month,
        amount: num(x.amount),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export function splitQuery(to: string, currency = "EGP") {
  return queryOptions({
    queryKey: ledgerKeys.split(to, currency),
    queryFn: async (): Promise<PartySplit[]> => {
      const r = await supabase.rpc("ledger_party_split", {
        _to: nul(to || null),
        _currency: currency,
      });
      if (r.error) fail(r.error, "تعذر تحميل أرصدة العملاء والموردين.");
      return (r.data ?? []).map((x) => ({ ...x, amount: num(x.amount), parties: num(x.parties) }));
    },
    placeholderData: (prev) => prev,
  });
}

export type EntryFilter = { from: string; to: string; q: string; source: string; account: string };

export function entriesQuery(f: EntryFilter) {
  return queryOptions({
    queryKey: ledgerKeys.entries(f),
    queryFn: async (): Promise<Entry[]> => {
      const r = await supabase.rpc("ledger_entries_list", {
        _from: nul(f.from || null),
        _to: nul(f.to || null),
        _q: nul(f.q || null),
        _source: nul(f.source || null),
        _account: nul(f.account || null),
        _limit: 500,
      });
      if (r.error) fail(r.error, "تعذر تحميل القيود.");
      return ((r.data as unknown as Entry[] | null) ?? []).map((e) => ({
        ...e,
        total: num(e.total),
        lines: (e.lines ?? []).map((l) => ({
          ...l,
          debit: num(l.debit),
          credit: num(l.credit),
          base_debit: num(l.base_debit ?? l.debit),
          base_credit: num(l.base_credit ?? l.credit),
          fx_rate: l.fx_rate === null || l.fx_rate === undefined ? null : num(l.fx_rate),
          fx_currency: l.fx_currency ?? null,
        })),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export type LinesFilter = {
  account: string;
  from: string;
  to: string;
  currency: string;
  party: string;
};

export function linesQuery(f: LinesFilter) {
  return queryOptions({
    queryKey: ledgerKeys.lines(f),
    enabled: Boolean(f.account),
    queryFn: async (): Promise<{ opening: number; lines: LedgerLine[] }> => {
      const r = await supabase.rpc("ledger_account_lines", {
        _account: f.account,
        _from: nul(f.from || null),
        _to: nul(f.to || null),
        _currency: f.currency,
        _party: nul(f.party || null),
      });
      if (r.error) fail(r.error, "تعذر تحميل دفتر الأستاذ.");
      const d = (r.data ?? {}) as { opening?: number; lines?: LedgerLine[] };
      return {
        opening: num(d.opening),
        lines: (d.lines ?? []).map((l) => ({
          ...l,
          debit: num(l.debit),
          credit: num(l.credit),
          fx_debit: num(l.fx_debit ?? l.debit),
          fx_credit: num(l.fx_credit ?? l.credit),
        })),
      };
    },
    placeholderData: (prev) => prev,
  });
}

export function profitQuery(from: string, to: string) {
  return queryOptions({
    queryKey: ledgerKeys.profit(from, to),
    queryFn: async (): Promise<ProfitRow[]> => {
      const r = await supabase.rpc("booking_profit", {
        _from: nul(from || null),
        _to: nul(to || null),
      });
      if (r.error) fail(r.error, "تعذر تحميل ربحية الحجوزات.");
      return (r.data ?? []).map((x) => ({
        ...x,
        kinds: x.kinds ?? [],
        sell: num(x.sell),
        cost: num(x.cost),
        paid: num(x.paid),
        supplier_paid: num(x.supplier_paid),
        missing_cost: num(x.missing_cost),
      }));
    },
    placeholderData: (prev) => prev,
  });
}

export const settingsQuery = queryOptions({
  queryKey: ledgerKeys.settings,
  queryFn: async (): Promise<{ lock_date: string | null }> => {
    const r = await supabase.rpc("ledger_settings_get");
    if (r.error) fail(r.error, "تعذر تحميل إعدادات الدفاتر.");
    return (r.data as { lock_date: string | null } | null) ?? { lock_date: null };
  },
});

export const refreshLedger = (qc: QueryClient) =>
  qc.invalidateQueries({ queryKey: ledgerKeys.all });

export async function saveAccount(p: {
  id?: string;
  parent_id?: string;
  code: string;
  name: string;
  notes?: string;
  is_active?: boolean;
  is_group?: boolean;
}) {
  const r = await supabase.rpc("ledger_account_save", { p });
  if (r.error) fail(r.error, "تعذر حفظ الحساب.");
  return r.data;
}

export async function postManualEntry(
  key: string,
  date: string,
  memo: string,
  currency: string,
  lines: { account: string; debit: number; credit: number; party?: string; memo?: string }[],
) {
  const r = await supabase.rpc("ledger_manual_entry", {
    _key: key,
    _date: date,
    _memo: memo,
    _currency: currency,
    _lines: lines,
  });
  if (r.error) fail(r.error, "تعذر تسجيل القيد.");
  return r.data;
}

export async function reverseEntry(id: string, date: string, reason: string) {
  const r = await supabase.rpc("ledger_reverse", {
    _entry: id,
    _date: nul(date || null),
    _reason: reason,
  });
  if (r.error) fail(r.error, "تعذر عكس القيد.");
  return r.data;
}

export async function lockBooks(date: string | null) {
  const r = await supabase.rpc("ledger_lock", { _date: nul(date) });
  if (r.error) fail(r.error, "تعذر إقفال الفترة.");
  return r.data;
}
