// Pure helpers of «طلب تحويل للمورد» on «مستحقات الدفع» (owner 2026-12-05): ONE request to a supplier for all or
// some of his bookings, the whole amount or a part. See SupplierBatch.tsx; the server checks every booking again.
import { formatMoney } from "@/features/operations/model";
import { num } from "./quick-deposit";

export type BatchRow = {
  reservation_id: string;
  ref: string;
  title: string;
  customer: string;
  /** the day it counts as late (lateOn) */
  late_on: string;
  /** what a request may still ask on this booking (the server's room) */
  room: number;
  /** an open request already on it (then it can't be picked) */
  open: { ref: string; status: string; by: string } | null;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** bookings that can go in the request: something still owed and no open request */
export const pickable = (r: BatchRow) => !r.open && r.room > 0.005;

/**
 * Spread a total over the picked bookings, the earliest late day first, each up to what it still owes.
 * Returns booking id → amount (as text for the boxes); what can't be placed is `left`.
 */
export function spreadTotal(
  rows: readonly BatchRow[],
  picked: ReadonlySet<string>,
  total: number,
): { amounts: Record<string, string>; left: number } {
  let left = r2(Math.max(total, 0));
  const amounts: Record<string, string> = {};
  const order = rows
    .filter((r) => picked.has(r.reservation_id) && pickable(r))
    .sort((a, b) => a.late_on.localeCompare(b.late_on) || a.ref.localeCompare(b.ref));
  for (const r of order) {
    const take = r2(Math.min(left, r.room));
    amounts[r.reservation_id] = take > 0 ? String(take) : "";
    left = r2(left - take);
  }
  return { amounts, left };
}

/** the request to send, or the first problem (Arabic) */
export function batchItems(
  rows: readonly BatchRow[],
  picked: ReadonlySet<string>,
  amounts: Readonly<Record<string, string>>,
  currency: string,
): { items: { reservation_id: string; amount: number }[]; total: number } | string {
  const items: { reservation_id: string; amount: number }[] = [];
  for (const r of rows) {
    if (!picked.has(r.reservation_id)) continue;
    if (!pickable(r)) return `الحجز ${r.ref} عليه طلب مفتوح أو مفيش عليه مستحق`;
    const v = num(amounts[r.reservation_id] ?? "");
    if (!(v > 0)) return `اكتب مبلغ الحجز ${r.ref} أو شيل علامته`;
    if (v > r.room + 0.001)
      return `مبلغ الحجز ${r.ref} أكبر من المستحق عليه (${formatMoney(r.room, currency)})`;
    items.push({ reservation_id: r.reservation_id, amount: v });
  }
  if (items.length === 0) return "اختار حجز واحد على الأقل";
  if (items.length > 60) return "حجوزات كتير في طلب واحد (60 بالكتير)";
  return { items, total: r2(items.reduce((s, x) => s + x.amount, 0)) };
}

/** «فيه طلب تحويل مفتوح» said fully: «TQ… من هاجر · مستني المدير · آخر ميعاد 10 ديسمبر» */
export function openText(
  o: { ref: string; status: string; by: string; batch_ref?: string | null },
  payBy: string,
): string {
  const parts = [
    `${o.batch_ref ? `${o.batch_ref} / ` : ""}${o.ref}${o.by ? ` من ${o.by}` : ""}`,
    o.status === "approved" ? "مستني التحويل من الحسابات" : "مستني موافقة المدير",
  ];
  if (payBy) parts.push(`آخر ميعاد ${payBy}`);
  return parts.join(" · ");
}
