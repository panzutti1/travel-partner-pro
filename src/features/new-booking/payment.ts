// «الدفع» in «إنشاء حجز» — pure helpers (owner's decision 2026-11-12). The booking team only says
// what the customer pays us and when; how and when WE pay the hotel / supplier is finance's business.
//  * «الدفع مش دلوقتي»: nothing now, the date the customer will pay.
//  * «العميل هيدفع دلوقتي»: any amount (no minimum) from his balance, a bank transfer and/or cash;
//    if part is left, how the rest is paid (transfer / cash / on arrival / at the hotel) and its date.
// On arrival / at the hotel become each line's plan parts (only where the terms allow them); the server
// splits the payments over the lines (what is due to us first) and keeps the date and way.
import type { Json } from "@/integrations/supabase/types";
import type { PaymentTerms, TermsLookup } from "@/features/payments/api";
import { lineTotal, type Line, type Pax } from "./model";

export type RestWay = "" | "transfer" | "cash" | "arrival" | "hotel";
export const REST_WAYS: { key: Exclude<RestWay, "">; label: string; hint: string }[] = [
  { key: "transfer", label: "تحويل بنكي", hint: "يحوّل الباقي لحسابنا" },
  { key: "cash", label: "كاش في خزنتنا", hint: "يدفع الباقي كاش في المكتب" },
  { key: "arrival", label: "عند الوصول", hint: "في خزنة الوصول بتاعتنا" },
  { key: "hotel", label: "في الفندق", hint: "يدفعه للفندق مباشرة" },
];
export const restWayLabel = (w: string) => REST_WAYS.find((x) => x.key === w)?.label ?? "";

export type PayState = {
  /** «العميل هيدفع دلوقتي» (false = «الدفع مش دلوقتي») */
  now: boolean;
  balance: string;
  transfer: { amount: string; account: string; method: string; ref: string };
  cash: { amount: string; account: string; receiver: string };
  /** when the customer pays (nothing now) or pays the rest (part now) */
  dueDate: string;
  /** how the rest is paid (part now) */
  restWay: RestWay;
};

export const emptyPay = (): PayState => ({
  now: false,
  balance: "",
  transfer: { amount: "", account: "", method: "", ref: "" },
  cash: { amount: "", account: "", receiver: "" },
  dueDate: "",
  restWay: "",
});

/** A draft saved before the new fields keeps working. */
export const restorePay = (p: Partial<PayState> | undefined): PayState => {
  const e = emptyPay();
  return {
    ...e,
    ...p,
    transfer: { ...e.transfer, ...p?.transfer },
    cash: { ...e.cash, ...p?.cash },
    dueDate: typeof p?.dueDate === "string" ? p.dueDate : "",
    restWay: REST_WAYS.some((w) => w.key === p?.restWay) ? (p!.restWay as RestWay) : "",
  };
};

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
  /** the rest may be collected on arrival in our cashbox */
  arrivalOk: boolean;
  /** most the customer may pay at the hotel (the hotel's %; the server also keeps it ≤ the hotel's due) */
  hotelCap: number;
};

export function linePays(
  lines: readonly Line[],
  pax: readonly Pax[],
  t: TermsLookup | undefined,
): LinePay[] {
  return lines.map((l) => {
    const total = lineTotal(l, pax);
    const terms = lineTerms(l, t);
    const amount = total.amount;
    return {
      key: l.key,
      total: amount,
      currency: total.currency,
      terms,
      arrivalOk: Boolean(terms?.arrival_account_id) && (amount ?? 0) > 0,
      hotelCap:
        terms && terms.hotel_pay !== "none" && amount !== null
          ? r2((amount * terms.hotel_max_pct) / 100)
          : 0,
    };
  });
}

/** Ways the rest can be paid for these lines (arrival / hotel only where some line allows it). */
export function restWays(rows: readonly LinePay[], currency: string) {
  const mine = rows.filter((r) => r.currency === currency);
  return REST_WAYS.filter(
    (w) =>
      (w.key !== "arrival" || mine.some((r) => r.arrivalOk)) &&
      (w.key !== "hotel" || mine.some((r) => r.hotelCap > 0)),
  );
}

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
  /** lines in another currency are owed too (they need the date) */
  const other = rows.some((r) => r.currency !== currency && (r.total ?? 0) > 0);
  const on = pay.now;
  const balance = on ? Math.min(Math.max(0, num(pay.balance) || 0), available) : 0;
  // money typed in another currency counts at the day's rate (the server converts it the same way)
  const transfer = on ? r2(Math.max(0, num(pay.transfer.amount) || 0) / (fx.transfer || 1)) : 0;
  const cash = on ? r2(Math.max(0, num(pay.cash.amount) || 0) / (fx.cash || 1)) : 0;
  const now = r2(balance + transfer + cash);
  const rest = r2(Math.max(0, total - now));
  // the rest on arrival / at the hotel: spread over the lines that allow it, in order
  const parts: Record<number, { arrival: number; hotel: number }> = {};
  let left = on && (pay.restWay === "arrival" || pay.restWay === "hotel") ? rest : 0;
  for (const r of mine) {
    const cap = pay.restWay === "arrival" ? (r.arrivalOk ? (r.total ?? 0) : 0) : r.hotelCap;
    const take = r2(Math.min(left, cap));
    if (take > 0) {
      parts[r.key] =
        pay.restWay === "arrival" ? { arrival: take, hotel: 0 } : { arrival: 0, hotel: take };
      left = r2(left - take);
    }
  }
  const arrival = r2(Object.values(parts).reduce((a, p) => a + p.arrival, 0));
  const hotel = r2(Object.values(parts).reduce((a, p) => a + p.hotel, 0));
  return {
    total,
    balance,
    transfer,
    cash,
    now,
    /** still owed after what is paid now */
    rest,
    arrival,
    hotel,
    /** owed to us later (by transfer / cash, or what arrival / the hotel can't take) */
    later: r2(rest - arrival - hotel),
    parts,
    other,
    /** a date is needed: something is still owed */
    needsDate: rest > 0 || other,
  };
}

export function payProblem(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  available: number,
  fx: PayFx = SAME,
  today = "",
): string | null {
  const s = paySummary(rows, pay, currency, available, fx);
  const dateProblem = (what: string) => {
    if (!s.needsDate) return null;
    if (!pay.dueDate) return `الدفع: حدد ${what}`;
    if (today && pay.dueDate < today) return "الدفع: التاريخ لازم يكون النهارده أو بعده";
    return null;
  };
  if (!pay.now) return dateProblem("العميل هيدفع إمتى");
  const nums = [pay.balance, pay.transfer.amount, pay.cash.amount].map(num);
  if (nums.some((x) => Number.isNaN(x) || x < 0)) return "الدفع: اكتب المبالغ أرقام موجبة";
  if (num(pay.balance) > available) return "الدفع: المبلغ أكبر من رصيد العميل";
  if (s.now <= 0) return "الدفع: اكتب المبلغ اللي العميل دفعه (أي مبلغ)";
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
  const slack = fx.transfer === 1 && fx.cash === 1 ? 0.001 : 0.05;
  if (s.now > s.total + slack) return "الدفع: المدفوع أكبر من سعر الحجز";
  if (s.rest > 0 && !pay.restWay) return "الدفع: اختار الباقي هيتدفع إزاي";
  if (s.rest > 0 && !restWays(rows, currency).some((w) => w.key === pay.restWay))
    return "الدفع: الطريقة دي مش متاحة للخدمات دي — اختار غيرها";
  return dateProblem("تاريخ دفع الباقي");
}

/** The payload parts for public.unified_booking_create. */
export function payPayload(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  available: number,
  fx: PayFx,
  cashMethod: string,
): { lines: Record<number, { arrival: number; hotel: number }>; group: Json } {
  const s = paySummary(rows, pay, currency, available, fx);
  const due = s.needsDate ? pay.dueDate : "";
  if (!pay.now) return { lines: {}, group: { payments: [], due_date: due, rest_way: "" } };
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
    lines: s.parts,
    group: {
      ...(num(pay.balance) > 0 ? { use_balance: { [currency]: num(pay.balance) } } : {}),
      payments,
      due_date: due,
      rest_way: s.rest > 0 ? pay.restWay : "",
    },
  };
}

/** «سجّل دفعة» on the booking page: any amount up to what is still owed, any time. */
export function collectProblem(
  pay: PayState,
  owed: number,
  currency: string,
  available: number,
  fx: PayFx = SAME,
): string | null {
  const p = { ...pay, now: true, restWay: "transfer" as const, dueDate: "9999-12-31" };
  const row: LinePay = {
    key: 0,
    total: owed,
    currency,
    terms: null,
    arrivalOk: false,
    hotelCap: 0,
  };
  const err = payProblem([row], p, currency, available, fx);
  return err === "الدفع: المدفوع أكبر من سعر الحجز"
    ? "الدفع: المبلغ أكبر من الباقي على الحجز"
    : err;
}
