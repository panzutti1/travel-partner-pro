// Pure rules of the «من / إلى» filter (see `PeriodFilter.tsx`).
export type Period = { from: string; to: string };
export const NO_PERIOD: Period = { from: "", to: "" };

export const hasPeriod = (p: Period) => Boolean(p.from || p.to);

/** a booking's first day inside the period (no period = everything; no date = only without a period) */
export function inPeriod(day: string | null | undefined, p: Period): boolean {
  if (!hasPeriod(p)) return true;
  const d = (day ?? "").slice(0, 10);
  if (!d) return false;
  return (!p.from || d >= p.from) && (!p.to || d <= p.to);
}
