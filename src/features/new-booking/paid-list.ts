// «اللي اتدفع» on the booking's page (owner 2026-12-05: «لو دفعة اتدفعت مكتوب تاريخ دفع وطريقة ورقم تحويل أو
// مستلم في خزنة … زرار الإيصال · اتوزعت على أنهي خدمات · مين سجّلها وإمتى»): every payment the customer made,
// once, even when it was spread over several services (one receipt each).
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";

export type PaidPart = { b: BookingDetail; p: DetailPayment; amount: number };
export type PaidRow = {
  key: string;
  date: string;
  currency: string;
  amount: number;
  method: string | null;
  account: string | null;
  accountKind: string | null;
  transferRef: string;
  receiver: string;
  by: string | null;
  at: string;
  check: DetailPayment["check"];
  fromBalance: boolean;
  /** a discount (GM / 3% tax), not money that came in */
  discount: boolean;
  /** the services it paid, with how much each */
  parts: PaidPart[];
};

const keyOf = (p: DetailPayment) =>
  [
    p.date,
    p.currency,
    p.from_balance ? "balance" : (p.method ?? ""),
    p.account ?? "",
    p.transfer_ref.trim() || `@${(p.created_at ?? "").slice(0, 19)}`,
  ].join("|");

/** The booking's payments, one row per payment (the same transfer / cash / balance on several services merged). */
export function paidRows(members: readonly BookingDetail[]): PaidRow[] {
  const out = new Map<string, PaidRow>();
  for (const b of members)
    for (const p of b.payments ?? []) {
      const k = keyOf(p);
      const row = out.get(k);
      if (row) {
        row.amount = Math.round((row.amount + p.amount) * 100) / 100;
        row.parts.push({ b, p, amount: p.amount });
        if (row.check !== "pending" && p.check === "pending") row.check = "pending";
        continue;
      }
      out.set(k, {
        key: k,
        date: p.date,
        currency: p.currency,
        amount: p.amount,
        method: p.method,
        account: p.account,
        accountKind: p.account_kind,
        transferRef: p.transfer_ref.trim(),
        receiver: p.receiver.trim(),
        by: p.by,
        at: p.created_at,
        check: p.check,
        fromBalance: p.from_balance,
        discount: /خصم/.test(p.method ?? ""),
        parts: [{ b, p, amount: p.amount }],
      });
    }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
}

/** How it was paid, in a few words: «تحويل بنكي · بنك مصر · رقم ft924», «كاش · خزنة المكتب · استلمها أحمد». */
export function paidHow(r: PaidRow): string {
  if (r.fromBalance) return "من رصيده عندنا";
  const cashbox = r.accountKind === "cashbox";
  const parts = [r.method || (cashbox ? "كاش" : "دفعة")];
  if (r.account) parts.push(r.account);
  if (r.transferRef) parts.push(`رقم ${r.transferRef}`);
  if (r.receiver) parts.push(`استلمها ${r.receiver}`);
  return parts.join(" · ");
}

/** Its state for the eye: a transfer / cash finance or the cashbox's custodian hasn't confirmed yet. */
export function paidState(r: PaidRow): { label: string; tone: "good" | "warn" } | null {
  if (r.check === "pending")
    return {
      label: r.accountKind === "cashbox" ? "مستني تأكيد الخزنة" : "مستني تأكيد الحسابات",
      tone: "warn",
    };
  if (r.check === "confirmed")
    return { label: r.accountKind === "cashbox" ? "وصل الخزنة" : "التحويل وصل", tone: "good" };
  return null;
}
