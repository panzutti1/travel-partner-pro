// Pure helpers of the portal's first screen (`ApogeeHero`) — they only lay out the snapshot's own amounts.
import type { PortalSnapshot } from "./model";

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Math.abs(n),
  );

/** «−750» + «.00»: the whole part and the cents apart (the cents are drawn dimmed) */
export function splitMoney(n: number): [string, string] {
  const s = fmt(n);
  const dot = s.lastIndexOf(".");
  const sign = n < -0.005 ? "−" : "";
  return [sign + s.slice(0, dot), s.slice(dot)];
}

const dayNo = (d: string) => Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/**
 * The period cut into `n` equal slices; each bar = the booking cost (by check-in) + the payments (by date) that
 * fall in it, on a log scale against the busiest slice (one big opening payment would flatten the rest). A slice
 * with nothing is a low dimmed bar.
 */
export function activityBars(
  snap: Pick<PortalSnapshot, "period" | "register" | "payments" | "currency">,
  n: number,
): { pct: number; empty: boolean; title: string }[] {
  const from = dayNo(snap.period.from);
  const to = Math.max(from, dayNo(snap.period.to));
  const span = to - from + 1;
  const sums = Array.from({ length: n }, () => 0);
  const slot = (d: string) => {
    if (!d || Number.isNaN(dayNo(d))) return -1;
    const k = Math.floor(((dayNo(d) - from) / span) * n);
    return Math.min(n - 1, Math.max(0, k));
  };
  for (const r of snap.register) {
    const k = slot(r.checkIn);
    if (k >= 0) sums[k]! += Math.abs(r.total);
  }
  for (const p of snap.payments) {
    const k = slot(p.date);
    if (k >= 0) sums[k]! += Math.abs(p.amount);
  }
  const max = Math.max(...sums);
  return sums.map((v) => ({
    pct:
      v > 0.005 && max > 0
        ? Math.max(8, Math.round((Math.log1p(v) / Math.log1p(max)) * 1000) / 10)
        : 4,
    empty: !(v > 0.005),
    title: v > 0.005 ? `${snap.currency} ${fmt(v)}` : "",
  }));
}

/** `n` dates spread over the period (dd/mm), first = the start, last = the end */
export function axisDays(fromIso: string, toIso: string, n: number): string[] {
  const from = dayNo(fromIso);
  const to = Math.max(from, dayNo(toIso));
  return Array.from({ length: n }, (_, i) => {
    const d = new Date((from + Math.round(((to - from) * i) / Math.max(1, n - 1))) * 86_400_000);
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}
