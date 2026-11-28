// «ملخص الإقامة» of an outside hotel card (owner's design 2026-11-28): read from the form, never hard-coded.
import { MEAL_PLANS } from "@/features/operations/model";

/** Week days of the weekend picker, Saturday first (ISO number). */
export const WEEK_DAYS_FULL: readonly [number, string][] = [
  [6, "السبت"],
  [7, "الأحد"],
  [1, "الاثنين"],
  [2, "الثلاثاء"],
  [3, "الأربعاء"],
  [4, "الخميس"],
  [5, "الجمعة"],
];

/** 2026-11-29 → 29/11/2026 ("" when not a date). */
export function dmy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

export const mealText = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m || "بدون وجبات";

export type StaySummary = {
  nights: number;
  period: string;
  meal: string;
  currency: string;
  regular: number;
  weekend: number;
};

export function staySummary(
  l: { checkIn: string; checkOut: string; meal: string; currency: string },
  nights: number,
  weekendNights: number,
): StaySummary {
  const n = nights > 0 ? nights : 0;
  const w = Math.min(Math.max(weekendNights, 0), n);
  const a = dmy(l.checkIn);
  const b = dmy(l.checkOut);
  return {
    nights: n,
    period: n > 0 && a && b ? `${a} – ${b}` : "",
    meal: mealText(l.meal),
    currency: l.currency,
    regular: n - w,
    weekend: w,
  };
}

/** «ليلة / ليلتين / 3 ليالي / 11 ليلة» */
export function nightsWord(n: number): string {
  if (n === 1) return "ليلة";
  if (n === 2) return "ليلتين";
  if (n >= 3 && n <= 10) return `${n} ليالي`;
  return `${n} ليلة`;
}
