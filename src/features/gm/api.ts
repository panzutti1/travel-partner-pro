// «مكتب المدير العام»: one read of everything waiting for the general manager (public.gm_inbox). Each part comes
// back only for whoever holds the right that decides it; decisions go through the existing RPCs.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";

export type InboxTransfer = {
  id: string;
  ref: string;
  purpose: string;
  category: string;
  amount: number;
  currency: string;
  description: string;
  payee: string | null;
  bank: string | null;
  source: string;
  party: string | null;
  booking: string | null;
  reservation_id: string | null;
  by: string | null;
  at: string;
};
export type InboxBill = {
  id: string;
  bill: string;
  invoice_no: string;
  supplier: string | null;
  supplier_id: string | null;
  currency: string;
  billed: number;
  cost: number | null;
  over: number;
  booking: string | null;
  reservation_id: string | null;
  status: "pending" | "disputed";
  note: string | null;
  at: string;
};
export type InboxLeave = {
  id: string;
  kind: string;
  from: string;
  to: string;
  days: number;
  reason: string;
  who: string;
  user_id: string;
  at: string;
};
export type InboxAttendance = {
  id: string;
  day: string;
  who: string;
  user_id: string;
  in_at: string | null;
  in_reason: string | null;
  in_distance: number | null;
  out_at: string | null;
  out_reason: string | null;
  out_distance: number | null;
};
export type GmInbox = {
  transfers?: InboxTransfer[];
  bills?: InboxBill[];
  leaves?: InboxLeave[];
  attendance?: InboxAttendance[];
  budgets?: { year: number; at: string; notes: string }[];
  payroll?: { month: string }[];
  year_close?: { year: number }[];
};

export const gmKeys = { inbox: ["gm", "inbox"] as const };

export const gmInboxQuery = queryOptions({
  queryKey: gmKeys.inbox,
  queryFn: async (): Promise<GmInbox> => {
    const r = await supabase.rpc("gm_inbox");
    if (r.error) {
      const msg = r.error.message ?? "";
      throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(r.error, "تعذر تحميل الطلبات."));
    }
    const d = (r.data ?? {}) as GmInbox;
    const n = (v: unknown) => (v == null ? null : Number(v));
    return {
      ...d,
      ...(d.transfers
        ? { transfers: d.transfers.map((t) => ({ ...t, amount: Number(t.amount) })) }
        : {}),
      ...(d.bills
        ? {
            bills: d.bills.map((b) => ({
              ...b,
              billed: Number(b.billed),
              cost: n(b.cost),
              over: Number(b.over),
            })),
          }
        : {}),
    };
  },
  staleTime: 30_000,
  refetchInterval: 120_000,
});

/** How many things wait for a decision (budgets / payroll / year close count as one each). */
export function inboxCount(d: GmInbox | undefined): number {
  if (!d) return 0;
  return (
    (d.transfers?.length ?? 0) +
    (d.bills?.length ?? 0) +
    (d.leaves?.length ?? 0) +
    (d.attendance?.length ?? 0) +
    (d.budgets?.length ?? 0) +
    (d.payroll?.length ?? 0) +
    (d.year_close?.length ?? 0)
  );
}

/** The rights that open «مكتب المدير العام» (any one is enough). */
export const GM_DESK_PERMISSIONS = [
  "transfer_requests.approve",
  "budget.approve",
  "payroll.approve",
  "ledger.close_year",
] as const;
