// Pure rules of the supplier statement PDF (owner 2026-12-08), kept apart so they can be tested.

/** What the customer paid AT THE SUPPLIER on a booking (by ref): everything collected there, and its part above
 *  the cost. */
export type CollectedAtSupplier = Record<string, { amount: number; extra: number }>;

/** the small text under a booking paid at the supplier (empty when nothing was collected there) */
export function collectedLine(c: { amount: number; extra: number } | undefined, cur: string): string {
  if (!c || !(c.amount > 0.005)) return "";
  const f = (n: number) =>
    new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  return c.extra > 0.005
    ? `تم السداد لدى المورد ${cur} ${f(c.amount)} — منها ${cur} ${f(c.extra)} زيادة عن التكلفة لصالحنا`
    : `تم السداد لدى المورد ${cur} ${f(c.amount)}`;
}

/** the register's bookings: everything but what has not started yet (owner 2026-12-08) */
export function registerBookings<T extends { checked_in?: boolean; status: string }>(list: readonly T[]): T[] {
  return list.filter((b) => !(b.checked_in === false && b.status !== "cancelled"));
}
