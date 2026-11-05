// «قفل السنة المالية»: pure helpers (no React, no Supabase).

export type YearWarning = { key: string; count: number; text: string; to: string; amount?: number };
export type YearCheck = {
  year: number;
  year_end: string;
  blockers: string[];
  warnings: YearWarning[];
  can_close: boolean;
  revenue: number;
  cost: number;
  expense: number;
  profit: number;
};
export type YearHistory = {
  id: string;
  year: number;
  status: "closed" | "reopened";
  profit: number;
  entry_ref: string | null;
  notes: string;
  warnings: YearWarning[];
  closed_at: string;
  closed_by: string | null;
  reopened_at: string | null;
  reopened_by: string | null;
  reopen_reason: string;
};
export type YearsOverview = {
  today: string;
  can_close: boolean;
  lock_date: string | null;
  years: number[];
  history: YearHistory[];
};

/** Where a year stands. */
export type YearState = "closed" | "ready" | "running";
export function yearState(year: number, today: string, history: readonly YearHistory[]): YearState {
  if (history.some((h) => h.year === year && h.status === "closed")) return "closed";
  return `${year}-12-31` < today ? "ready" : "running";
}

/** The year to show first: the oldest finished year that is still open, else the current one. */
export function defaultYear(o: Pick<YearsOverview, "years" | "today" | "history">): number {
  const open = [...o.years]
    .sort((a, b) => a - b)
    .filter((y) => yearState(y, o.today, o.history) === "ready");
  return open[0] ?? Number(o.today.slice(0, 4));
}

/** Only the latest closed year can be reopened. */
export function latestClosed(history: readonly YearHistory[]): number | null {
  const ys = history.filter((h) => h.status === "closed").map((h) => h.year);
  return ys.length ? Math.max(...ys) : null;
}

/** Days left until 31 December (0 once it is over). */
export function daysToYearEnd(today: string): number {
  const t = Date.parse(`${today}T00:00:00Z`);
  const end = Date.parse(`${today.slice(0, 4)}-12-31T00:00:00Z`);
  return Math.max(0, Math.round((end - t) / 86_400_000));
}
