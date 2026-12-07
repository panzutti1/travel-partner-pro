// Room-by-room check-in and the money (owner 2026-11-24, R26-00774): pure helpers shared by «التسكين الفعلي»
// and the quick «تم التسكين» on a manifest row.
import { formatMoney } from "@/features/operations/model";
import type { MarksPreview } from "./api";
import { statusOf, type ManifestRow, type Phase, type Status } from "./model";

/** Which rooms can't go in yet and how much each still needs. */
export function blockedText(pv: MarksPreview): string {
  return pv.rooms
    .filter((x) => !x.eligible)
    .map(
      (x) =>
        `${x.name}${x.guest ? ` (${x.guest})` : ""}: محتاجة ${formatMoney(x.short, pv.currency)} كمان — سجّل الدفع أو اطلب استثناء`,
    )
    .join(" · ");
}

/** The units of one manifest line and how many of them went in. */
export type LineMarks = { total: number; in: number };

/**
 * Where a manifest line shows: «كشف الوصول» while some of its rooms / people are still to come, «قيد التنفيذ»
 * (or «المكتملة») once some went in. A line with no room-by-room marks follows the booking (`inPhases`).
 */
export function lineInPhase(m: LineMarks, phase: Phase): boolean {
  if (m.total === 0) return true;
  return phase === "arrivals" ? m.in < m.total : m.in > 0;
}

/** Part agreed at the hotel / supplier not recorded yet that the screen may ask about (0 = don't ask). */
export function hotelToAsk(pv: MarksPreview): number {
  return pv.can_record && (pv.hotel_left ?? 0) > 0.005 ? (pv.hotel_left ?? 0) : 0;
}

/** Ask before saving: these rooms take money paid to us, or the customer may have paid the hotel for them. */
export function needsConfirm(pv: MarksPreview): boolean {
  return pv.rooms.some((x) => x.taken > 0.005) || (pv.hotel_left ?? 0) > 0.005;
}

/** Paid at the hotel above what is left on the booking: it becomes the customer's balance (owner 2026-12-07). */
export function hotelExtra(pv: Pick<MarksPreview, "owed">, paid: number | null): number {
  if (paid === null || pv.owed == null) return 0;
  return Math.max(0, Math.round((paid - Math.max(Number(pv.owed), 0)) * 100) / 100);
}

/** What is typed as paid at the hotel: a positive number up to what is left on the customer (null = wrong). */
export function readHotelPaid(text: string): number | null {
  const n = Number(
    String(text)
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
      .replace(/[,،\s]/g, ""),
  );
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * The status of ONE manifest line (fix 2026-11-27): a line whose rooms / people all went in reads «اتسكن»
 * even while the booking still waits for its final check-in; otherwise the booking's own status.
 */
export function lineStatus(
  r: Pick<ManifestRow, "stage" | "start" | "no_show_at">,
  m: LineMarks,
  today: string,
): Status {
  if (m.total > 0 && m.in >= m.total) return "in";
  return statusOf(r, today);
}
