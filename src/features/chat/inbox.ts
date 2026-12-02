// Small helpers shared by the bell and the inbox page.
import type { InboxKind } from "./api";

export const KIND_LABEL: Record<InboxKind, string> = {
  mention: "ذكرك",
  comment: "تعليق",
  booking_update: "تحديث حجز",
  assigned: "اتنقل لك",
  leave_request: "طلب إجازة",
  leave_decision: "قرار إجازة",
  attendance: "حضور",
};
export const KIND_TONE: Record<InboxKind, string> = {
  mention: "bg-primary/15 text-primary",
  comment: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  booking_update: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  assigned: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  leave_request: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  leave_decision: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  attendance: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};

/** "/hotel-bookings?open=…" → the route and its search params. */
export function parseLink(link: string): { to: string; search: Record<string, string> } {
  const u = new URL(link, "http://x");
  return { to: u.pathname, search: Object.fromEntries(u.searchParams) };
}
