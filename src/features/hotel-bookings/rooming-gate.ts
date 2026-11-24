// Check-in («تأكيد التسكين») gate (owner 2026-11-24): a booking is not checked in while the customer still owes,
// unless (1) a credit customer is inside the limit / accounting approved it, or (2) the rest is to be paid to the
// hotel / supplier directly and that is recorded with the check-in. A customer's balance is applied first
// («استخدام الرصيد»), which lowers what is owed.
export type CheckInGate =
  | { ok: true; via: "paid" | "credit" | "hotel" }
  | { ok: false; reason: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function checkInGate(i: {
  outstanding: number;
  mode: "cash" | "credit";
  /** credit customer: inside the limit, or the accounts approved going over it */
  creditOk: boolean;
  /** the rest was already recorded as paid to the hotel / supplier */
  hotelAmount: number;
  /** the amount typed now as collected by the hotel / supplier ("" when empty) */
  collected: string;
  /** the other services of the booking are still loading */
  loading?: boolean;
}): CheckInGate {
  if (i.loading) return { ok: false, reason: "جارٍ حساب إجمالي الحجز…" };
  if (!(i.outstanding > 0)) return { ok: true, via: "paid" };
  if (i.mode === "credit" && i.creditOk) return { ok: true, via: "credit" };
  const typed = Number(i.collected);
  const hotel = r2(i.hotelAmount) + (Number.isFinite(typed) && typed > 0 ? r2(typed) : 0);
  if (hotel >= r2(i.outstanding)) return { ok: true, via: "hotel" };
  return {
    ok: false,
    reason:
      i.mode === "credit"
        ? "العميل تجاوز حده الائتماني — لازم موافقة الحسابات قبل التسكين، أو حصّل الباقي."
        : "العميل لسه عليه باقي — حصّل الأول قبل التسكين. لو هيدفع الباقي عند الفندق اكتب المبلغ تحت، ولو عنده رصيد استخدمه من «استخدام الرصيد».",
  };
}

export type PoolMember = { id: string; day: string; due: number; paid: number; label: string };

/**
 * The booking's money as ONE pool covering its periods / services in date order (owner 2026-11-24): a period
 * can be checked in once what the customer paid in all covers it and the ones before it. `shortfall` is what is
 * still missing for this period; `rest` what is still unpaid on the whole booking; `later` the periods after it
 * that the pool does not cover.
 */
export function poolCoverage(members: readonly PoolMember[], selfId: string) {
  const sorted = [...members].sort((a, b) => a.day.localeCompare(b.day));
  const at = sorted.findIndex((m) => m.id === selfId);
  if (at < 0) return { shortfall: 0, rest: 0, later: [] as string[] };
  const pool = r2(sorted.reduce((a, m) => a + m.paid, 0));
  let cum = 0;
  const later: string[] = [];
  sorted.forEach((m, i) => {
    cum = r2(cum + m.due);
    if (i > at && cum > pool + 0.005) later.push(m.label);
  });
  const upTo = r2(sorted.slice(0, at + 1).reduce((a, m) => a + m.due, 0));
  const total = r2(sorted.reduce((a, m) => a + m.due, 0));
  return {
    shortfall: Math.max(0, r2(upTo - pool)),
    rest: Math.max(0, r2(total - pool)),
    later,
  };
}
