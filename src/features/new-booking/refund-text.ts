// What happened to money an amendment gave back (owner 2026-11-28: «الـ400 اتخصموا من مديونية العميل — مفيش طلب
// رد»): refunded by a request, kept against his debt, or both — said on save. The booking log says it too
// (event `refund_netted`).
import { formatMoney } from "@/features/operations/model";

export type RefundOutcome = {
  back_to_customer?: number | null;
  refund_request?: string | null;
  refund_amount?: number | null;
  refund_netted?: number | null;
};

/** « — …» to append to the save message ("" when no money went back). */
export function refundOutcomeText(r: RefundOutcome | null | undefined, currency: string): string {
  if (!r) return "";
  const back = Number(r.back_to_customer ?? 0);
  const refunded = r.refund_request ? Number(r.refund_amount ?? 0) : 0;
  const netted = Number(r.refund_netted ?? 0);
  const money = (n: number) => formatMoney(n, currency);
  if (r.refund_request && netted > 0.005)
    return ` — اتفتح طلب رد ${r.refund_request} بمبلغ ${money(refunded)} للمدير العام، و${money(netted)} اتخصموا من مديونية العميل`;
  if (r.refund_request)
    return ` — اتفتح طلب رد ${r.refund_request} بمبلغ ${money(refunded)} للمدير العام`;
  if (netted > 0.005) return ` — الـ${money(netted)} اتخصموا من مديونية العميل — مفيش طلب رد`;
  if (back > 0.005) return ` — ${money(back)} رجعت لرصيد العميل`;
  return "";
}
