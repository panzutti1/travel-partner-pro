// Payment terms in plain words, and the limits they put on a booking line (previews only;
// ops_private.pay_plan_set checks the same on the server).
import type { PaymentTerms } from "./api";

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => `${Number.isInteger(x) ? x : x.toFixed(2).replace(/\.?0+$/, "")}%`;

/** «مقدم 20% قبل الإرسال · الباقي عند الوصول (خزنة الغردقة) · لحد 50% في الفندق» */
export function termsText(t: PaymentTerms | null | undefined): string {
  if (!t) return "";
  return [
    t.min_prepay_pct > 0 ? `مقدم ${pct(t.min_prepay_pct)} قبل الإرسال` : "",
    t.arrival_account_id ? `الباقي ممكن عند الوصول (${t.arrival_account_name ?? "خزنة"})` : "",
    t.hotel_pay === "full"
      ? "ممكن يدفع حق الفندق كله في الفندق"
      : t.hotel_pay === "part"
        ? `لحد ${pct(t.hotel_max_pct)} في الفندق`
        : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type Limits = {
  /** paid to us (and confirmed) before the booking is sent */
  prepayMin: number;
  /** most that may be left for arrival + the hotel together */
  later: number;
  hotelMax: number;
  arrival: boolean;
  hotel: boolean;
};

export function termsLimits(t: PaymentTerms | null | undefined, total: number): Limits | null {
  if (!t) return null;
  return {
    prepayMin: r2((total * t.min_prepay_pct) / 100),
    later: r2((total * (100 - t.min_prepay_pct)) / 100),
    hotelMax: r2((total * t.hotel_max_pct) / 100),
    arrival: Boolean(t.arrival_account_id),
    hotel: t.hotel_pay !== "none",
  };
}

/** First problem with the parts left for arrival / the hotel on one line. */
export function planProblem(
  t: PaymentTerms | null | undefined,
  total: number | null,
  arrival: number,
  hotel: number,
): string | null {
  if (arrival < 0 || hotel < 0) return "المبالغ لازم تكون موجبة";
  if (arrival === 0 && hotel === 0) return null;
  const l = termsLimits(t, total ?? 0);
  if (!l || total === null) return "الدفع عند الوصول أو في الفندق مش متاح هنا";
  if (arrival > 0 && !l.arrival) return "الدفع عند الوصول مش متاح هنا";
  if (hotel > 0 && !l.hotel) return "الدفع في الفندق مش متاح هنا";
  if (hotel > l.hotelMax) return `أقصى مبلغ في الفندق ${l.hotelMax}`;
  if (r2(arrival + hotel) > l.later)
    return `لازم ${pct(t!.min_prepay_pct)} على الأقل تتدفع لينا مقدم (أقصى بعدين ${l.later})`;
  return null;
}

/** What still has to reach us before sending, after what is paid now. */
export function dueBeforeSend(
  t: PaymentTerms | null | undefined,
  total: number,
  arrival: number,
  hotel: number,
): number {
  const l = termsLimits(t, total);
  if (l && l.prepayMin > 0) return l.prepayMin;
  if (arrival + hotel >= total && total > 0) return 0;
  return r2(Math.max(0, total - arrival - hotel));
}
