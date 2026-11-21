// «تقرير الموظفين» pure helpers (owner 2026-11-21): tenure, the period presets, labels for service kinds and
// stages, and the money figures derived from `staff_overview` (no new definitions — see AGENTS.md).
import { presetRange } from "@/features/crm/model";
import type { MoneyRow } from "@/features/crm/api";

/** «سنة و3 شهور» / «5 شهور» / «12 يوم» since a day. */
export function tenure(since: string, now = new Date()): string {
  const s = new Date(`${since.slice(0, 10)}T00:00:00Z`);
  let months =
    (now.getUTCFullYear() - s.getUTCFullYear()) * 12 + now.getUTCMonth() - s.getUTCMonth();
  if (now.getUTCDate() < s.getUTCDate()) months -= 1;
  if (months < 1) {
    const days = Math.max(0, Math.floor((now.getTime() - s.getTime()) / 86_400_000));
    return days <= 1 ? "من النهارده" : days === 2 ? "يومين" : `${days} يوم`;
  }
  const y = Math.floor(months / 12);
  const m = months % 12;
  const ys = y === 0 ? "" : y === 1 ? "سنة" : y === 2 ? "سنتين" : `${y} سنين`;
  const ms =
    m === 0 ? "" : m === 1 ? "شهر" : m === 2 ? "شهرين" : m <= 10 ? `${m} شهور` : `${m} شهر`;
  return [ys, ms].filter(Boolean).join(" و");
}

export type PeriodKey = "all" | "month" | "last" | "year" | "custom";
export const PERIODS: [PeriodKey, string][] = [
  ["all", "من الأول"],
  ["month", "الشهر ده"],
  ["last", "الشهر اللي فات"],
  ["year", "السنة دي"],
];
/** The dates sent to `staff_overview` (null = open). */
export function periodRange(k: PeriodKey, now = new Date()): [string | null, string | null] {
  if (k === "all" || k === "custom") return [null, null];
  return presetRange(k, now);
}

export const KIND_AR: Record<string, string> = {
  hotel: "فنادق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرات",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلات اليوم",
  other: "خدمات أخرى",
};
export const STAGE_AR: Record<string, string> = {
  awaiting: "لسه ماتبعتش للمورد",
  hotel_confirmation: "مستني تأكيد المورد",
  confirmed: "مؤكد",
  checked_in: "اتسكن / اتنفذ",
  cancelled: "ملغي",
  none: "من غير مرحلة",
};
export const STAGE_ORDER = [
  "awaiting",
  "hotel_confirmation",
  "confirmed",
  "checked_in",
  "cancelled",
  "none",
];

/** Collection rate on the bookings he made in the period: paid ÷ due (null when nothing is due). */
export const collectionRate = (m: Pick<MoneyRow, "paid" | "due">) =>
  m.due > 0 ? Math.round((100 * m.paid) / m.due) : null;

export const moneyText = (n: number, cur = "EGP") =>
  `${Math.round(n).toLocaleString("en-US")} ${cur === "EGP" ? "ج.م" : cur}`;
