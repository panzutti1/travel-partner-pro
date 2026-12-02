// «مكتب المدير العام»: one read of everything waiting for the general manager (public.gm_inbox). Each part comes
// back only for whoever holds the right that decides it; decisions go through the existing RPCs.
import type { CheckinEx } from "@/features/hotel-bookings/CheckinException";
import { queryOptions } from "@tanstack/react-query";
import type { LateInstallment, PriceApproval } from "@/features/hotel-bookings/api";
import {
  readEarlyExits,
  readRoomNoShows,
  type EarlyExitRequest,
  type RoomNoShowRequest,
} from "@/features/manifest/api";
import { readCancellation, type Cancellation } from "@/features/cancellations/model";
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
  /** the supplier / customer the money goes to (for the «اعمل مقاصة» hint) */
  party_id?: string | null;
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
  /** above the booking's cost: only the general manager may accept it */
  gm_only: boolean;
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
  /** the employee's direct manager when it is someone else (he may decide too) */
  manager: string | null;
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
  manager: string | null;
};
/** Money we were told arrived: a bank transfer (finance or the GM confirm) or cash into a cashbox. */
export type InboxCheck = {
  doc: string;
  kind: "transfer" | "cashbox";
  ref: string;
  amount: number;
  currency: string;
  account: string | null;
  method: string | null;
  transfer_ref: string | null;
  doc_date: string;
  customer: string | null;
  booking: string | null;
  reservation_id: string | null;
  by: string | null;
  at: string;
  /** the account's responsible employee: then only he or the GM confirms (finance can't) */
  custodian?: string | null;
};
/** A credit customer's booking over the limit, waiting before it goes to the supplier. */
export type InboxCredit = {
  reservation_id: string;
  ref: string;
  customer: string;
  why: string | null;
  title: string | null;
  start: string | null;
  currency: string;
  due: number;
  paid: number;
  by: string | null;
  at: string;
};
export type GmInbox = {
  transfers?: InboxTransfer[];
  checks?: InboxCheck[];
  credit?: InboxCredit[];
  bills?: InboxBill[];
  leaves?: InboxLeave[];
  attendance?: InboxAttendance[];
  budgets?: { year: number; at: string; notes: string }[];
  payroll?: { month: string }[];
  year_close?: { year: number }[];
  /** customer instalments past their date (a warning — nothing to decide) */
  late_pay?: LateInstallment[];
  /** bookings sold under the minimum / cost waiting for the GM */
  prices?: PriceApproval[];
  /** cancelled bookings whose money waits for the GM or finance («الإلغاء») */
  cancels?: Cancellation[];
  /** room settlements from كشف الوصول waiting for the GM */
  rooms?: RoomNoShowRequest[];
  /** early exits of a checked-in room waiting for the GM */
  early_exits?: EarlyExitRequest[];
  /** check-ins refused for money, asked as an exception (owner 2026-11-27) */
  checkin_ex?: CheckinEx[];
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
      ...(d.rooms ? { rooms: readRoomNoShows(d.rooms) } : {}),
      ...(d.early_exits ? { early_exits: readEarlyExits(d.early_exits) } : {}),
      ...(d.cancels
        ? { cancels: (d.cancels as unknown as Record<string, unknown>[]).map(readCancellation) }
        : {}),
    };
  },
  staleTime: 30_000,
  refetchInterval: 120_000,
});

/** The desk's departments (panel items and `?tab=`); '' = everything. */
export type DeskTab = "" | "requests" | "finance" | "bookings" | "cancels" | "hr";
export const DESK_TABS: { tab: DeskTab; label: string }[] = [
  { tab: "", label: "كل اللي مستنيك" },
  { tab: "requests", label: "طلبات التحويل" },
  { tab: "finance", label: "الحسابات" },
  { tab: "bookings", label: "الحجوزات" },
  { tab: "cancels", label: "الإلغاء" },
  { tab: "hr", label: "الموظفين" },
];
export const isDeskTab = (v: unknown): v is DeskTab =>
  typeof v === "string" && DESK_TABS.some((x) => x.tab === v);

/** How many things wait in a department ('' = all). Budgets / payroll / year close count one each. */
export function tabCount(d: GmInbox | undefined, tab: DeskTab): number {
  if (!d) return 0;
  const n = (a?: unknown[]) => a?.length ?? 0;
  const parts: Record<Exclude<DeskTab, "">, number> = {
    requests: n(d.transfers),
    finance: n(d.checks) + n(d.bills) + n(d.budgets) + n(d.payroll) + n(d.year_close),
    bookings: n(d.checkin_ex) + n(d.prices) + n(d.credit) + n(d.late_pay),
    cancels: n(d.cancels) + n(d.rooms) + n(d.early_exits),
    hr: n(d.leaves) + n(d.attendance),
  };
  return tab ? parts[tab] : Object.values(parts).reduce((a, b) => a + b, 0);
}

export function inboxCount(d: GmInbox | undefined): number {
  return tabCount(d, "");
}

/** The desk is the general manager's (the only holder of transfer_requests.approve). */
export const GM_DESK_PERMISSIONS = ["transfer_requests.approve"] as const;
