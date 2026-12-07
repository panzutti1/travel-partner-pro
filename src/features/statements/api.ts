// Detailed statement of account: public.party_statement_detail (bookings + money movements) next to
// the running ledger public.fin_party_statement.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import type { PartyKind } from "@/features/finance/api";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export type StayLine = {
  kind: "stay";
  title: string;
  date: string;
  check_in: string;
  check_out: string;
  nights: number;
  meal_plan: string;
  status: string;
  confirmation: string | null;
  rooms: {
    type: string;
    code: string;
    qty: number;
    names: string[] | null;
    total?: number | null;
  }[];
  /** money (2026-11-19): selling side for a customer, cost side for a supplier */
  cancelled?: boolean;
  total?: number | null;
  children?: number | null;
  addons?: StatementAddons | null;
  adjust?: number | null;
};
/** a line's extras / discount: `sell` (customer) or `cost` (supplier) per extra */
export type StatementAddons = {
  extras?: { name: string; sell?: number; cost?: number }[];
  customer_discount?: number;
  supplier_discount?: number;
};
export type ExtraLine = {
  kind: "extra";
  title: string;
  service_kind: string | null;
  date: string;
  persons: number | null;
  names: string[] | null;
  status: string;
  confirmation: string | null;
  details: Record<string, unknown> | null;
  cancelled?: boolean;
  qty?: number | null;
  unit?: number | null;
  total?: number | null;
};
export type TransferLine = {
  kind: "transfer";
  title: string;
  date: string;
  seats: number;
  status: string;
  confirmation: string | null;
  cancelled?: boolean;
  total?: number | null;
};
export type StatementBooking = {
  id: string;
  ref: string;
  date: string;
  status: string;
  stage: string | null;
  customer: string | null;
  lead_guest: string;
  created_at: string;
  lines: (StayLine | ExtraLine | TransferLine)[];
  amount: number;
  paid: number;
  /** part the customer pays the hotel / supplier directly, planned and not recorded yet (already in `paid`) */
  at_supplier?: number;
  at_supplier_total?: number;
  customer_due_date?: string | null;
  supplier_due_date?: string | null;
  /** checked in / done, or a room marked «سكن» (supplier statements, owner 2026-12-07) */
  checked_in?: boolean;
};
export type StatementMove = {
  id: string;
  ref: string;
  kind: string;
  date: string;
  created_at: string;
  status: string;
  reversal_of: string | null;
  direction: "in" | "out";
  amount: number;
  method: string | null;
  method_kind: string | null;
  account: string | null;
  account_kind: string | null;
  transfer_ref: string;
  counterparty: string;
  notes: string;
  check: "pending" | "confirmed" | "rejected" | null;
  bookings: { ref: string; amount: number }[];
  by: string | null;
  /** «يُسدَّد لدى مقدم الخدمة»: planned at the supplier, recorded with check-in (status "planned") */
  planned?: boolean;
};
export type StatementDetail = {
  party: {
    id: string;
    name: string;
    code: string;
    mode: "cash" | "credit";
    credit_limit: number;
    is_customer: boolean;
    is_supplier: boolean;
    payment_days: number;
    phone: string | null;
    email: string | null;
  };
  side: PartyKind;
  currency: string;
  from: string | null;
  to: string | null;
  generated_at: string;
  bookings: StatementBooking[];
  moves: StatementMove[];
  /** our insurance with the supplier now (a guarantee, not a payment for bookings) */
  insurance?: number;
};

/**
 * One bank transfer that paid several bookings is saved as a receipt per booking (same transfer number, account,
 * day): the statement shows it as ONE movement — one line to tick against the bank statement.
 */
export function mergeTransferMoves(moves: readonly StatementMove[]): StatementMove[] {
  const out: StatementMove[] = [];
  const at = new Map<string, number>();
  for (const m of moves) {
    const ref = (m.transfer_ref ?? "").trim();
    if (!ref || m.reversal_of || m.planned) {
      out.push(m);
      continue;
    }
    const key = [
      ref,
      m.kind,
      m.direction,
      m.date,
      m.account ?? "",
      m.method ?? "",
      m.status,
      m.check ?? "",
      m.counterparty,
    ].join("|");
    const i = at.get(key);
    const first = i === undefined ? undefined : out[i];
    if (i === undefined || !first) {
      at.set(key, out.length);
      out.push(m);
      continue;
    }
    out[i] = {
      ...first,
      ref: `${first.ref} / ${m.ref}`,
      amount: Math.round((first.amount + m.amount) * 100) / 100,
      bookings: [...first.bookings, ...m.bookings],
      notes: `تحويل واحد موزّع على ${first.bookings.length + m.bookings.length} حجوزات`,
    };
  }
  return out;
}

export function statementDetailQuery(s: {
  party: string;
  side: PartyKind;
  currency: string;
  from: string;
  to: string;
}) {
  return queryOptions({
    queryKey: ["st", "detail", s] as const,
    queryFn: async (): Promise<StatementDetail> => {
      const r = await supabase.rpc("party_statement_detail", {
        _party: s.party,
        _side: s.side,
        _currency: s.currency,
        ...(s.from ? { _from: s.from } : {}),
        ...(s.to ? { _to: s.to } : {}),
      });
      if (r.error) fail(r.error, "تعذر تحميل كشف الحساب.");
      const d = r.data as unknown as StatementDetail;
      return { ...d, moves: mergeTransferMoves(d.moves ?? []) };
    },
    enabled: Boolean(s.party && s.currency),
  });
}
