// «الدفع» in «إنشاء حجز» — pure helpers (owner's decision 2026-11-12). The booking team only says
// what the customer pays us and when; how and when WE pay the hotel / supplier is finance's business.
//  * «الدفع مش دلوقتي»: nothing now, the date the customer will pay.
//  * «العميل هيدفع دلوقتي»: any amount (no minimum) from his balance, a bank transfer and/or cash;
//    if part is left, how the rest is paid (transfer / cash / on arrival / at the hotel) and its date.
//  * «عند المورد» now (owner 2026-12-08): what he paid the hotel / supplier while booking — recorded as PAID at once
//    (the server sends the booking and records it); the rest may still be «عند المورد» later.
//  * Paying more than the booking is allowed (owner 2026-12-08): the extra becomes the customer's balance.
//  * Either way, what is left may be «على كذا دفعة» (owner 2026-11-18): instalments, each with its own
//    date, amount and way; they must add up to what is left (`ops_private.ub_customer_due`).
// On arrival (only where the terms give a cashbox) / at the supplier (every line) become each line's plan parts; the server
// splits the payments over the lines (what is due to us first) and keeps the date and way.
import type { Json } from "@/integrations/supabase/types";
import type { PaymentTerms, TermsLookup } from "@/features/payments/api";
import { lineTotal, type Line, type Pax } from "./model";
import {
  collectionAmount,
  fitTargets,
  targetProblem,
  type CollectionOption,
  type CollectionTarget,
} from "./collection-targets";

export type RestWay = "" | "transfer" | "cash" | "arrival" | "hotel";
export const REST_WAYS: { key: Exclude<RestWay, "">; label: string; hint: string }[] = [
  { key: "transfer", label: "تحويل بنكي", hint: "يحوّل الباقي لحسابنا" },
  { key: "cash", label: "كاش", hint: "يدفع الباقي كاش في خزنتنا" },
  { key: "arrival", label: "عند الوصول", hint: "في خزنة الوصول بتاعتنا" },
  { key: "hotel", label: "عند المورد", hint: "يدفعه للفندق / المورد مباشرة" },
];
export const restWayLabel = (w: string) => REST_WAYS.find((x) => x.key === w)?.label ?? "";

export type PayState = {
  /** «العميل هيدفع دلوقتي» (false = «الدفع مش دلوقتي») */
  now: boolean;
  balance: string;
  transfer: { amount: string; account: string; method: string; ref: string };
  cash: { amount: string; account: string; receiver: string };
  /** paid to the hotel / supplier right now (booking currency) */
  supplier: { amount: string; targets?: CollectionTarget[] };
  /** Explicit service allocation; absent on old drafts until they are reviewed. */
  collectionScoped?: boolean;
  laterTargets?: CollectionTarget[];
  /** when the customer pays (nothing now) or pays the rest (part now) */
  dueDate: string;
  /** how the rest is paid (part now) or how he pays later (nothing now; optional) */
  restWay: RestWay;
  /** «على كذا دفعة» instead of one date */
  split: boolean;
  installments: Installment[];
  /** the cashbox the customer pays into on arrival (any active cashbox; owner 2026-12-05) */
  arrivalBox: string;
  /** «هيدفع كام؟» for one later way: empty = the rest; more than the rest = the planned extra (owner 2026-12-15) */
  laterAmount: string;
};

export type PayWay = Exclude<RestWay, "">;
export type Installment = {
  key: number;
  date: string;
  amount: string;
  way: PayWay;
  targets?: CollectionTarget[];
};

export const emptyPay = (): PayState => ({
  now: false,
  balance: "",
  transfer: { amount: "", account: "", method: "", ref: "" },
  cash: { amount: "", account: "", receiver: "" },
  supplier: { amount: "" },
  dueDate: "",
  restWay: "",
  split: false,
  installments: [],
  arrivalBox: "",
  laterAmount: "",
});

/** A draft saved before the new fields keeps working. */
export const restorePay = (p: Partial<PayState> | undefined): PayState => {
  const e = emptyPay();
  return {
    ...e,
    ...p,
    transfer: { ...e.transfer, ...p?.transfer },
    cash: { ...e.cash, ...p?.cash },
    supplier: { ...e.supplier, ...p?.supplier },
    dueDate: typeof p?.dueDate === "string" ? p.dueDate : "",
    restWay: p?.restWay && REST_WAYS.some((w) => w.key === p.restWay) ? p.restWay : "",
    split: p?.split === true,
    arrivalBox: typeof p?.arrivalBox === "string" ? p.arrivalBox : "",
    laterAmount: typeof p?.laterAmount === "string" ? p.laterAmount : "",
    installments: Array.isArray(p?.installments)
      ? p.installments
          .filter((x) => x && REST_WAYS.some((w) => w.key === x.way))
          .map((x, i) => ({
            key: typeof x.key === "number" ? x.key : i + 1,
            date: typeof x.date === "string" ? x.date : "",
            amount: typeof x.amount === "string" ? x.amount : String(x.amount ?? ""),
            way: x.way,
            ...(Array.isArray(x.targets) ? { targets: x.targets } : {}),
          }))
      : [],
  };
};

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** «قسّم بالتساوي»: n equal instalments (cents on the last) from today up to the day before the trip
    (or a month apart with no trip date), keeping the ways already picked. */
export function splitEvenly(
  total: number,
  n: number,
  today: string,
  start: string,
  prev: readonly Installment[] = [],
  way: PayWay = "transfer",
): Installment[] {
  const count = Math.max(2, Math.min(24, Math.floor(n)));
  const each = Math.floor((total / count) * 100) / 100;
  const end = start && start > today ? addDays(start, -1) : "";
  const span = end
    ? Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000)
    : 30 * (count - 1);
  return Array.from({ length: count }, (_, i) => ({
    key: i + 1,
    date: addDays(today, Math.round((span * i) / (count - 1))),
    amount: String(i === count - 1 ? r2(total - each * (count - 1)) : each),
    way: prev[i]?.way ?? prev[prev.length - 1]?.way ?? way,
    ...(prev[i]?.targets ? { targets: prev[i]?.targets } : {}),
  }));
}

/** Sums of the typed instalments by way. */
export function installmentSums(rows: readonly Installment[]) {
  const by = { transfer: 0, cash: 0, arrival: 0, hotel: 0 } as Record<PayWay, number>;
  for (const r of rows) by[r.way] = r2(by[r.way] + (num(r.amount) || 0));
  return { ...by, total: r2(by.transfer + by.cash + by.arrival + by.hotel) };
}

/** A schedule above what is left: the latest payments are cut down (dropped at 0) and the cut part is the planned
    extra, paid the way of the latest payment — the server's `ops_private.inst_trim_extra` does the same. */
export function trimInstallments(rows: readonly Installment[], owed: number) {
  const sorted = [...rows].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.key - b.key,
  );
  const total = installmentSums(sorted).total;
  let rem = r2(total - Math.max(0, owed));
  if (rem <= 0.01) return { rows: sorted, extra: 0, way: null as PayWay | null };
  const extra = rem;
  let way: PayWay | null = null;
  const out = sorted.map((r) => ({ ...r }));
  for (let i = out.length - 1; i >= 0 && rem > 0; i--) {
    const row = out[i];
    if (!row) continue;
    const a = num(row.amount) || 0;
    const cut = Math.min(rem, a);
    if (!way) way = row.way;
    row.amount = String(r2(a - cut));
    if (row.targets) row.targets = fitTargets(row.targets, r2(a - cut));
    rem = r2(rem - cut);
  }
  return { rows: out.filter((r) => (num(r.amount) || 0) > 0), extra, way };
}

/** A problem in a schedule that must add up to `total` (null = fine). Used at booking and on the
    booking page. */
export function installmentsProblem(
  rows: readonly Installment[],
  total: number,
  today: string,
  ways: readonly PayWay[] = ["transfer", "cash", "arrival", "hotel"],
  allowExtra = false,
  /** less than what is left (owner 2026-12-16): the rest is the customer's debt, no date */
  allowLess = false,
): string | null {
  if (rows.length < 2) return "الدفعات: لازم دفعتين أو أكتر (أو اختار دفعة واحدة)";
  if (rows.length > 24) return "الدفعات: أكتر حاجة 24 دفعة";
  for (const [i, r] of rows.entries()) {
    const a = num(r.amount);
    if (!r.date) return `الدفعة ${i + 1}: حدد التاريخ`;
    if (today && r.date < today) return `الدفعة ${i + 1}: التاريخ لازم يكون النهارده أو بعده`;
    if (Number.isNaN(a) || a <= 0) return `الدفعة ${i + 1}: اكتب المبلغ`;
    if (!ways.includes(r.way)) return `الدفعة ${i + 1}: الطريقة دي مش متاحة للخدمات دي`;
  }
  const sum = installmentSums(rows).total;
  // more than what is left (owner 2026-12-15): the extra is planned as the customer's balance
  if (allowExtra && sum > total) return null;
  if (allowLess && sum < total) return null;
  if (Math.abs(sum - total) > 0.01)
    return sum < total
      ? `الدفعات: فاضل ${r2(total - sum)} مش متقسم`
      : `الدفعات: مجموعها أكبر من الباقي بـ ${r2(sum - total)}`;
  return null;
}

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
  collector?: CollectionOption;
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
      // on arrival in any of our cashboxes, on every service (owner 2026-12-05) — the cashbox is picked with it
      arrivalOk: (amount ?? 0) > 0,
      // any booking may be collected (all or part) at the supplier (owner 2026-11-22)
      hotelCap: amount !== null && amount > 0 ? r2(amount) : 0,
    };
  });
}

/** Ways the rest can be paid for these lines (arrival into any of our cashboxes and at the supplier: every service). */
export function restWays(rows: readonly LinePay[], currency: string) {
  const mine = rows.filter((r) => r.currency === currency);
  return REST_WAYS.filter(
    (w) =>
      (w.key !== "arrival" || mine.some((r) => r.arrivalOk)) &&
      // «عند المورد» for every service, even before its price is typed (owner 2026-11-27: «في أي حالة متاحة»);
      // only the booking's older debt (key −1, when adding services) can't be paid at a new supplier
      (w.key !== "hotel" || mine.some((r) => r.key >= 0)),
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
  // paid at the supplier now: in the booking's currency, on the new services (not the booking's older debt)
  const supplier = on ? Math.max(0, num(pay.supplier?.amount) || 0) : 0;
  const now = r2(balance + transfer + cash + supplier);
  const rest = r2(Math.max(0, total - now));
  /** more than the booking: the customer's balance */
  const extra = r2(Math.max(0, now - total));
  // what goes on arrival / at the hotel: the picked way for the whole rest, or the instalments' parts
  const split = pay.split && !other;
  // a schedule above the rest: the latest payments are cut to fit, the cut part is the planned extra
  const trim = split ? trimInstallments(pay.installments, rest) : null;
  const sums = installmentSums(trim ? trim.rows : pay.installments);
  // «هيدفع كام؟» above the rest for one later way (owner 2026-12-15)
  const later =
    !split && rest > 0 && (pay.laterAmount ?? "").trim() !== "" ? num(pay.laterAmount) : NaN;
  const planExtra = trim
    ? trim.extra
    : Number.isFinite(later) && later > rest
      ? r2(later - rest)
      : 0;
  const planWay: PayWay | "" = trim ? (trim.way ?? "") : planExtra > 0 ? pay.restWay : "";
  // less than the rest (owner 2026-12-16): the part not planned is the customer's debt, with no date and no way
  const planDebt =
    rest <= 0
      ? 0
      : split
        ? r2(Math.max(0, rest - sums.total))
        : Number.isFinite(later) && later >= 0 && later < rest
          ? r2(rest - later)
          : 0;
  /** what the date / way / schedule covers */
  const planRest = r2(rest - planDebt);
  let wantArrival = split ? sums.arrival : pay.restWay === "arrival" ? planRest : 0;
  let wantHotel = split ? sums.hotel : pay.restWay === "hotel" ? planRest : 0;
  // what he paid the supplier now goes on the new services in order, each up to its price; anything above all of
  // them rides on the last one (the server records it there and the extra becomes his balance)
  const paidThere: Record<number, number> = {};
  const scoped =
    pay.collectionScoped === true ||
    mine.some((r) => r.collector) ||
    Boolean(
      pay.laterTargets?.length ||
      pay.supplier.targets?.length ||
      pay.installments.some((r) => r.targets?.length),
    );
  let wantNow = supplier;
  const open = mine.filter((r) => r.key >= 0);
  if (scoped) {
    for (const t of pay.supplier.targets ?? []) {
      const key = Number(t.key);
      if (open.some((r) => r.key === key)) paidThere[key] = collectionAmount(t.amount) || 0;
    }
    wantNow = 0;
  }
  for (const r of scoped ? [] : open) {
    const p = r2(Math.min(wantNow, Math.max(0, r.total ?? 0)));
    if (p > 0) paidThere[r.key] = p;
    wantNow = r2(wantNow - p);
  }
  const lastNow = open[open.length - 1];
  if (wantNow > 0 && lastNow) paidThere[lastNow.key] = r2((paidThere[lastNow.key] ?? 0) + wantNow);
  // spread over the lines that allow it, in order (arrival first, then the hotel's share)
  const parts: Record<number, { arrival: number; hotel: number; supplierNow?: number }> = {};
  const plannedThere: Record<number, number> = {};
  if (scoped) {
    const ts = split
      ? (trim?.rows ?? pay.installments)
          .filter((r) => r.way === "hotel")
          .flatMap((r) => r.targets ?? [])
      : pay.restWay === "hotel"
        ? fitTargets(pay.laterTargets, planRest)
        : [];
    for (const t of ts)
      plannedThere[Number(t.key)] = r2(
        (plannedThere[Number(t.key)] ?? 0) + (collectionAmount(t.amount) || 0),
      );
  }
  for (const r of mine) {
    const room = Math.max(0, (r.total ?? 0) - Math.min(paidThere[r.key] ?? 0, r.total ?? 0));
    const a = r2(Math.min(wantArrival, r.arrivalOk ? room : 0));
    const h = r2(Math.min(scoped ? (plannedThere[r.key] ?? 0) : wantHotel, r.hotelCap, room - a));
    if (a > 0 || h > 0) parts[r.key] = { arrival: Math.max(0, a), hotel: Math.max(0, h) };
    wantArrival = r2(wantArrival - Math.max(0, a));
    wantHotel = r2(wantHotel - Math.max(0, h));
  }
  const arrival = r2(Object.values(parts).reduce((a, p) => a + p.arrival, 0));
  const hotel = r2(Object.values(parts).reduce((a, p) => a + p.hotel, 0));
  // the planned part at the supplier includes what was paid there now (up to the line's price)
  for (const [k, v] of Object.entries(paidThere)) {
    const key = Number(k);
    const total = Math.max(0, mine.find((r) => r.key === key)?.total ?? 0);
    const p = parts[key] ?? { arrival: 0, hotel: 0 };
    parts[key] = { ...p, hotel: r2(p.hotel + Math.min(v, total)), supplierNow: v };
  }
  return {
    total,
    balance,
    transfer,
    cash,
    supplier,
    now,
    extra,
    /** planned above the booking (paid later): it becomes his balance once he pays it */
    planExtra,
    planWay,
    /** planned below the rest: stays owed as the customer's debt, no date (owner 2026-12-16) */
    planDebt,
    /** the part of the rest the date / way / schedule covers */
    planRest,
    /** the schedule as it is saved (cut to the rest when it adds up to more) */
    planRows: trim ? trim.rows : pay.installments,
    /** still owed after what is paid now */
    rest,
    arrival,
    hotel,
    /** owed to us later (by transfer / cash, or what arrival / the hotel can't take) */
    later: r2(planRest - arrival - hotel),
    parts,
    other,
    /** «على كذا دفعة» in force (one currency only) */
    split,
    /** instalments on arrival / at the hotel that no line can take */
    overflow: split ? r2(sums.arrival - arrival + (sums.hotel - hotel)) : 0,
    /** a date is needed: something is still owed */
    needsDate: planRest > 0 || other,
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
  if (pay.collectionScoped || rows.some((r) => r.collector)) {
    const options = rows.flatMap((r) => (r.collector ? [r.collector] : []));
    const check = (t: CollectionTarget[] | undefined, amount: number) =>
      targetProblem(t, amount, options);
    const actualError = pay.now ? check(pay.supplier.targets, s.supplier) : null;
    if (actualError) return actualError;
    if (s.split) {
      for (const r of pay.installments)
        if (r.way === "hotel") {
          const e = check(r.targets, collectionAmount(r.amount));
          if (e) return e;
        }
    } else if (pay.restWay === "hotel" && s.planRest + s.planExtra > 0) {
      const e = check(pay.laterTargets, s.planRest + s.planExtra);
      if (e) return e;
    }
  }
  const boxProblem =
    (s.arrival > 0 || (s.planExtra > 0 && s.planWay === "arrival")) && !pay.arrivalBox
      ? "الدفع: اختار الخزنة اللي العميل هيدفع فيها عند الوصول"
      : null;
  const dateProblem = (what: string) => {
    if (!s.needsDate) return null;
    if (!pay.dueDate) return `الدفع: حدد ${what}`;
    if (today && pay.dueDate < today) return "الدفع: التاريخ لازم يكون النهارده أو بعده";
    return null;
  };
  const splitProblem = () => {
    const err = installmentsProblem(
      pay.installments,
      s.rest,
      today,
      restWays(rows, currency).map((w) => w.key),
      true,
      true,
    );
    if (err) return err;
    if (s.overflow > 0.01) return "الدفعات: عند الوصول / في الفندق أكبر من المسموح للخدمات دي";
    return null;
  };
  // «هيدفع كام؟» (owner 2026-12-15): empty = the rest, more = the planned extra; less (owner 2026-12-16) = the rest
  // of it is the customer's debt
  const laterProblem = () => {
    if (s.split || s.rest <= 0 || (pay.laterAmount ?? "").trim() === "") return null;
    const v = num(pay.laterAmount);
    if (Number.isNaN(v) || v < 0) return "الدفع: اكتب المبلغ اللي هيدفعه بعدين رقم موجب";
    if (s.planExtra > 0 && !s.planWay) return "الدفع: اختار الزيادة هتتدفع إزاي";
    return null;
  };
  if (boxProblem) return boxProblem;
  const lp = laterProblem();
  if (lp) return lp;
  if (!pay.now) {
    if (s.split && s.rest > 0) return splitProblem();
    if (s.planRest <= 0) return null;
    if (pay.restWay && !restWays(rows, currency).some((w) => w.key === pay.restWay))
      return "الدفع: الطريقة دي مش متاحة للخدمات دي — اختار غيرها";
    return dateProblem("العميل هيدفع إمتى");
  }
  const nums = [pay.balance, pay.transfer.amount, pay.cash.amount, pay.supplier?.amount].map(num);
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
  if (s.supplier > 0 && !rows.some((r) => r.currency === currency && r.key >= 0))
    return "الدفع: مفيش خدمة جديدة يتدفع لها عند المورد";
  if (!(fx.transfer > 0) || !(fx.cash > 0)) return "الدفع: مفيش سعر صرف للعملة دي — اسأل الحسابات";
  // more than the booking is fine (owner 2026-12-08): the extra goes to the customer's balance
  if (s.split && s.rest > 0) return splitProblem();
  if (s.planRest > 0 && !pay.restWay) return "الدفع: اختار الباقي هيتدفع إزاي";
  if (s.planRest > 0 && !restWays(rows, currency).some((w) => w.key === pay.restWay))
    return "الدفع: الطريقة دي مش متاحة للخدمات دي — اختار غيرها";
  return dateProblem("تاريخ دفع الباقي");
}

/** The payload parts for public.unified_booking_create. */
/** a line's parts on arrival / at the supplier, with the arrival cashbox */
export type LinePart = { arrival: number; hotel: number; box?: string; supplier_now?: number };

export function payPayload(
  rows: readonly LinePay[],
  pay: PayState,
  currency: string,
  available: number,
  fx: PayFx,
  cashMethod: string,
): { lines: Record<number, LinePart>; group: Json } {
  const s = paySummary(rows, pay, currency, available, fx);
  // the arrival cashbox goes with every line that has a part on arrival
  const lines: Record<number, LinePart> = Object.fromEntries(
    Object.entries(s.parts).map(([k, { supplierNow, ...v }]) => {
      const part: LinePart = v.arrival > 0 && pay.arrivalBox ? { ...v, box: pay.arrivalBox } : v;
      return [k, supplierNow ? { ...part, supplier_now: supplierNow } : part];
    }),
  );
  // a schedule cut down to one payment by the planned extra is saved as one date
  const one = s.split && s.rest > 0 && s.planRows.length === 1 ? s.planRows[0] : null;
  const split = s.split && s.rest > 0 && !one;
  const due = one ? one.date : s.needsDate && !split ? pay.dueDate : "";
  const installments: Json[] = split
    ? s.planRows.map((r) => ({ date: r.date, amount: num(r.amount), way: r.way }))
    : [];
  const extra =
    s.planExtra > 0 && s.planWay
      ? {
          extra_planned: s.planExtra,
          extra_way: s.planWay,
          extra_currency: currency,
          ...(s.planWay === "arrival" && pay.arrivalBox ? { extra_box: pay.arrivalBox } : {}),
        }
      : {};
  const debt = s.planDebt > 0 ? { debt_planned: s.planDebt } : {};
  const scoped = pay.collectionScoped === true || rows.some((r) => r.collector);
  const targets = (ts: CollectionTarget[] | undefined) =>
    (ts ?? []).map((t) => ({
      line_index: rows.findIndex((r) => String(r.key) === t.key),
      amount: collectionAmount(t.amount),
      ...(t.supplierId ? { supplier_id: t.supplierId } : {}),
    }));
  const explicit = scoped
    ? {
        collection_explicit: true,
        collection_now: pay.now ? targets(pay.supplier.targets) : [],
        collection_items: s.split
          ? pay.installments.map((r) => ({
              date: r.date,
              amount: collectionAmount(r.amount),
              way: r.way,
              targets: r.way === "hotel" ? targets(r.targets) : [],
            }))
          : s.planRest + s.planExtra > 0
            ? [
                {
                  date: pay.dueDate,
                  amount: s.planRest + s.planExtra,
                  way: pay.restWay,
                  targets: pay.restWay === "hotel" ? targets(pay.laterTargets) : [],
                },
              ]
            : [],
        ...(pay.arrivalBox ? { extra_box: pay.arrivalBox } : {}),
      }
    : {};
  const sched = { ...(split ? { installments } : {}), ...extra, ...debt, ...explicit };
  const way = one ? one.way : pay.restWay;
  if (!pay.now)
    return {
      lines,
      group: {
        payments: [],
        due_date: due,
        rest_way: split || s.planRest <= 0 ? "" : way,
        ...sched,
      },
    };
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
      due_date: due,
      rest_way: s.planRest > 0 && !split ? way : "",
      ...sched,
    },
  };
}

/** «سجّل دفعة» on the booking page: any amount, any time — above what is still owed, the extra is his balance. */
export function collectProblem(
  pay: PayState,
  owed: number,
  currency: string,
  available: number,
  fx: PayFx = SAME,
): string | null {
  const p = {
    ...pay,
    now: true,
    restWay: "transfer" as const,
    dueDate: "9999-12-31",
    split: false,
  };
  const row: LinePay = {
    key: 0,
    total: owed,
    currency,
    terms: null,
    arrivalOk: false,
    hotelCap: 0,
  };
  const err = payProblem([row], p, currency, available, fx);
  // more than what is left (owner 2026-12-07): the extra becomes the customer's balance on the server
  return err === "الدفع: المدفوع أكبر من سعر الحجز" ? null : err;
}

/** What a payment brings above what is still owed (it goes to the customer's balance). */
export function overpaid(paid: number, owed: number) {
  return Math.max(0, Math.round((paid - Math.max(0, owed)) * 100) / 100);
}

/** What is saved: the schedule cut to what is left, and the planned extra above it (owner 2026-12-15). */
export function planOf(rows: readonly Installment[], owed: number) {
  if (rows.length === 1) {
    const typed = (rows[0]!.amount ?? "").trim() !== "";
    const a = Number((rows[0]!.amount ?? "").replace(/,/g, ""));
    const extra = typed && Number.isFinite(a) && a > owed ? r2(a - owed) : 0;
    // less than what is left (owner 2026-12-16): the rest is the customer's debt, no date
    const debt = typed && Number.isFinite(a) && a >= 0 && a < owed ? r2(owed - a) : 0;
    return { rows: [...rows], extra, way: extra > 0 ? rows[0]!.way : null, debt };
  }
  const t = trimInstallments(rows, owed);
  return { ...t, debt: r2(Math.max(0, owed - installmentSums(rows).total)) };
}
