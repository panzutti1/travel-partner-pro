// «الدفع» in «حجز جديد» — pure helpers. Per line: the part left for arrival (our cashbox) and the
// part paid at the hotel, as the hotel's / supplier's payment terms allow. For the whole booking:
// the customer's balance, a bank transfer and cash paid now (the server splits them over the lines:
// each line's minimum first).
import type { Json } from "@/integrations/supabase/types";
import type { PaymentTerms, TermsLookup } from "@/features/payments/api";
import { dueBeforeSend, planProblem } from "@/features/payments/model";
import { lineTotal, type Line, type Pax } from "./model";

export type PayState = {
  /** per line key: amounts typed for arrival and the hotel */
  parts: Record<number, { arrival: string; hotel: string }>;
  balance: string;
  transfer: { amount: string; account: string; method: string; ref: string };
  cash: { amount: string; account: string; receiver: string };
};

export const emptyPay = (): PayState => ({
  parts: {},
  balance: "",
  transfer: { amount: "", account: "", method: "", ref: "" },
  cash: { amount: "", account: "", receiver: "" },
});

const num = (s: string | undefined) => {
  const v = (s ?? "").trim().replace(/,/g, "");
  if (v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** The supplier whose terms apply to a line (hotels are looked up by hotel id). */
export function lineSupplier(l: Line): string {
  if (l.type === "hotel") return "";
  if (l.type === "external_hotel") return l.channel === "intermediary" ? l.supplierId : "";
  return l.source === "offer" ? (l.offer?.supplier ?? "") : l.supplierId;
}

export function lineTerms(l: Line, t: TermsLookup | undefined): PaymentTerms | null {
  if (!t) return null;
  if (l.type === "hotel") return l.hotelId ? (t.hotels[l.hotelId] ?? null) : null;
  // outside hotel bought direct: the hotel's own terms (it may have them as a registered hotel)
  if (l.type === "external_hotel" && l.channel === "direct")
    return l.hotelId ? (t.hotels[l.hotelId] ?? null) : null;
  const s = lineSupplier(l);
  return s ? (t.parties[s] ?? null) : null;
}

export type LinePay = {
  key: number;
  total: number | null;
  currency: string;
  terms: PaymentTerms | null;
  arrival: number;
  hotel: number;
  /** must reach us before the booking is sent */
  beforeSend: number;
  problem: string | null;
};

export function linePays(
  lines: readonly Line[],
  pax: readonly Pax[],
  pay: PayState,
  t: TermsLookup | undefined,
): LinePay[] {
  return lines.map((l) => {
    const total = lineTotal(l, pax);
    const terms = lineTerms(l, t);
    const arrival = num(pay.parts[l.key]?.arrival);
    const hotel = num(pay.parts[l.key]?.hotel);
    const bad = Number.isNaN(arrival) || Number.isNaN(hotel);
    return {
      key: l.key,
      total: total.amount,
      currency: total.currency,
      terms,
      arrival: bad ? 0 : arrival,
      hotel: bad ? 0 : hotel,
      // no terms: any confirmed payment is enough to send (the server's rule)
      beforeSend:
        total.amount === null || !terms
          ? 0
          : dueBeforeSend(terms, total.amount, arrival || 0, hotel || 0),
      problem: bad ? "اكتب المبلغ أرقام بس" : planProblem(terms, total.amount, arrival, hotel),
    };
  });
}

/** Money paid now in the booking's main currency, and what is still due to us. */
/** Units of the payment account's currency for one unit of the booking's currency (1 = same currency). */
export type PayFx = { transfer: number; cash: number };
const SAME: PayFx = { transfer: 1, cash: 1 };

export function paySummary(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  available: number,
  fx: PayFx = SAME,
) {
  const mine = rows.filter((r) => r.currency === currency && r.total !== null);
  const total = r2(mine.reduce((a, r) => a + (r.total ?? 0), 0));
  const hotel = r2(mine.reduce((a, r) => a + r.hotel, 0));
  const arrival = r2(mine.reduce((a, r) => a + r.arrival, 0));
  const beforeSend = r2(mine.reduce((a, r) => a + r.beforeSend, 0));
  const balance = Math.min(Math.max(0, num(pay.balance) || 0), available);
  // money typed in another currency counts at the day's rate (the server converts it the same way)
  const transfer = r2(Math.max(0, num(pay.transfer.amount) || 0) / (fx.transfer || 1));
  const cash = r2(Math.max(0, num(pay.cash.amount) || 0) / (fx.cash || 1));
  const now = r2(balance + transfer + cash);
  /** a line with no payment terms waits for any payment before it is sent */
  const needsAny = mine.some((r) => !r.terms && (r.total ?? 0) > 0);
  return {
    total,
    hotel,
    arrival,
    /** paid to us before / after sending (not on arrival, not at the hotel) */
    toUs: r2(total - hotel - arrival),
    beforeSend,
    balance,
    transfer,
    cash,
    now,
    /** still short of the minimum before sending (the booking waits) */
    short: r2(Math.max(0, beforeSend - now)),
    needsAny,
  };
}

export function payProblem(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  available: number,
  fx: PayFx = SAME,
): string | null {
  const bad = rows.find((r) => r.problem);
  if (bad) return `الدفع: ${bad.problem}`;
  const nums = [pay.balance, pay.transfer.amount, pay.cash.amount].map(num);
  if (nums.some((x) => Number.isNaN(x) || x < 0)) return "الدفع: اكتب المبالغ أرقام موجبة";
  if (num(pay.balance) > available) return "الدفع: المبلغ أكبر من رصيد العميل";
  if (num(pay.transfer.amount) > 0) {
    if (!pay.transfer.account) return "الدفع: اختار الحساب اللي اتحول عليه";
    if (!pay.transfer.method) return "الدفع: اختار طريقة التحويل";
    if (!pay.transfer.ref.trim()) return "الدفع: اكتب رقم التحويل";
  }
  if (num(pay.cash.amount) > 0) {
    if (!pay.cash.account) return "الدفع: اختار الخزنة";
    if (pay.cash.receiver.trim().length < 2) return "الدفع: اكتب اسم مستلم الكاش";
  }
  if (!(fx.transfer > 0) || !(fx.cash > 0)) return "الدفع: مفيش سعر صرف للعملة دي — اسأل الحسابات";
  const s = paySummary(rows, pay, currency, available, fx);
  // what we may take now: everything except the hotel's part
  const slack = fx.transfer === 1 && fx.cash === 1 ? 0.001 : 0.05;
  if (s.now > r2(s.total - s.hotel) + slack) return "الدفع: المدفوع دلوقتي أكبر من المطلوب لينا";
  return null;
}

/** The payload parts for public.unified_booking_create. */
export function payPayload(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  cashMethod: string,
): { lines: Record<number, { arrival: number; hotel: number }>; group: Json } {
  const lines = Object.fromEntries(
    rows.map((r) => [r.key, { arrival: r.arrival, hotel: r.hotel }]),
  );
  const payments: Json[] = [];
  if (num(pay.transfer.amount) > 0)
    payments.push({
      account_id: pay.transfer.account,
      method_id: pay.transfer.method,
      amount: num(pay.transfer.amount),
      transfer_ref: pay.transfer.ref.trim(),
    });
  if (num(pay.cash.amount) > 0)
    payments.push({
      account_id: pay.cash.account,
      method_id: cashMethod,
      amount: num(pay.cash.amount),
      receiver: pay.cash.receiver.trim(),
    });
  return {
    lines,
    group: {
      ...(num(pay.balance) > 0 ? { use_balance: { [currency]: num(pay.balance) } } : {}),
      payments,
    },
  };
}
