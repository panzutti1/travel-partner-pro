// Labels and formatting for KPI dashboards.
import { getLang } from "@/lib/i18n";
import type { Metric, Unit } from "./api";

export const DEPTS = {
  sales: { label: "المبيعات", en: "Sales" },
  operations: { label: "الحجوزات والعمليات", en: "Bookings & operations" },
  finance: { label: "الحسابات", en: "Finance" },
  purchasing: { label: "التعاقدات والمشتريات", en: "Contracting & purchasing" },
  general_manager: { label: "الإدارة", en: "Management" },
} as const;
export type Dept = keyof typeof DEPTS;
export const DEPT_ORDER: Dept[] = [
  "sales",
  "operations",
  "finance",
  "purchasing",
  "general_manager",
];
export const deptLabel = (d: string | null | undefined) =>
  d && d in DEPTS ? DEPTS[d as Dept][getLang() === "en" ? "en" : "label"] : "—";

const METRIC_EN: Record<string, string> = {
  bookings: "Bookings",
  sales: "Sales value",
  profit: "Profit",
  collected: "Collected",
  collection_rate: "Collection rate",
  completed: "Delivered bookings",
  receipts: "Receipts",
  verified: "Transfers reviewed",
  verify_hours: "Avg. review time (h)",
  requests_paid: "Transfer requests paid",
  suppliers: "New suppliers",
  hotels: "New hotels",
  seasons: "Price seasons",
  approvals: "Transfer decisions",
  credit_approvals: "Credit approvals",
  decision_hours: "Avg. decision time (h)",
};
export const metricLabel = (m: { key: string; label: string }) =>
  getLang() === "en" ? (METRIC_EN[m.key] ?? m.label) : m.label;

const nf = new Intl.NumberFormat("en-EG", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-EG", { maximumFractionDigits: 1 });

/** 1,234,567 → «1.23M» for hero numbers; full figure elsewhere. */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${nf1.format(n / 1_000_000)}M`;
  if (a >= 10_000) return `${nf.format(n / 1000)}K`;
  return nf.format(n);
}

export function fmt(v: number | null | undefined, unit: Unit): string {
  if (v === null || v === undefined) return "—";
  switch (unit) {
    case "money":
      return getLang() === "en" ? `EGP ${nf.format(v)}` : `${nf.format(v)} ج.م`;
    case "percent":
      return `${nf1.format(v)}%`;
    case "hours":
      return `${nf1.format(v)} ${getLang() === "en" ? "h" : "س"}`;
    default:
      return nf.format(v);
  }
}

/** change vs the previous period, in percent (null when there is nothing to compare). */
export function change(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0;
  return Math.round(((cur - prev) / Math.abs(prev)) * 100);
}

export type Band = "top" | "good" | "watch" | "low" | "none";
export function band(score: number | null | undefined): Band {
  if (score === null || score === undefined) return "none";
  if (score >= 110) return "top";
  if (score >= 90) return "good";
  if (score >= 70) return "watch";
  return "low";
}
const BAND_TEXT: Record<Band, [string, string]> = {
  top: ["متفوق", "Outstanding"],
  good: ["على الهدف", "On target"],
  watch: ["قريب من الهدف", "Close to target"],
  low: ["أقل من الهدف", "Below target"],
  none: ["بدون هدف", "No target"],
};
export const bandLabel = (b: Band) => BAND_TEXT[b][getLang() === "en" ? 1 : 0];
export const BAND_TONE: Record<Band, string> = {
  top: "text-[oklch(0.5_0.11_80)]",
  good: "text-primary",
  watch: "text-[oklch(0.5_0.11_65)]",
  low: "text-bad",
  none: "text-muted-foreground",
};
export const BAND_STROKE: Record<Band, string> = {
  top: "var(--gold)",
  good: "var(--primary)",
  watch: "var(--warn)",
  low: "var(--bad)",
  none: "var(--border)",
};

export function monthStart(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}
const loc = () => (getLang() === "en" ? "en-GB" : "ar-EG");
export const monthLabel = (m: string) =>
  new Intl.DateTimeFormat(loc(), { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${m}T00:00:00Z`),
  );
export const monthTick = (m: string) =>
  new Intl.DateTimeFormat(loc(), { month: "short", timeZone: "UTC" }).format(
    new Date(`${m}T00:00:00Z`),
  );

export const metricOf = (metrics: Metric[], key: string) => metrics.find((m) => m.key === key);

const STAGE_TEXT: Record<string, [string, string]> = {
  awaiting: ["انتظار التأكيد", "Awaiting confirmation"],
  hotel_confirmation: ["تأكيد من المورد", "Supplier confirmation"],
  confirmed: ["مؤكد", "Confirmed"],
  checked_in: ["منفذ", "Delivered"],
  cancelled: ["ملغى", "Cancelled"],
};
export const stageText = (k: string) => STAGE_TEXT[k]?.[getLang() === "en" ? 1 : 0] ?? k;
