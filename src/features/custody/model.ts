// «العهدة»: words and pure helpers (owner 2026-12-02).
import type { Custody, CustodyItem, CustodyStatus } from "./api";

export const STATUS_LABEL: Record<CustodyStatus, string> = {
  requested: "مستنية موافقة المدير العام",
  approved: "اتوافق عليها — مستنية الصرف",
  rejected: "اترفضت",
  cancelled: "اتلغت",
  open: "مفتوحة",
  settled: "اتسوّت",
  to_salary: "اتخصمت من المرتب",
  written_off: "اتشالت على الشركة",
};

export const ITEM_STATUS: Record<CustodyItem["status"], string> = {
  pending: "مستني المراجعة",
  approved: "اتقبل",
  rejected: "اترفض",
  withdrawn: "اتسحب",
};

export const CATEGORY_LABEL: Record<string, string> = {
  mission: "مأمورية وانتقالات",
  purchase: "مشتريات ومستلزمات",
  other: "مصروفات أخرى",
};

export const ACTION_LABEL: Record<string, string> = {
  requested: "اتطلبت",
  paid: "اتصرفت",
  item_expense: "اتسجل مصروف",
  item_return: "اتسجل رد فلوس",
  item_withdrawn: "بند اتسحب",
  item_approved: "بند اتقبل",
  item_rejected: "بند اترفض",
  extended: "الميعاد اتمد",
  to_salary: "اتحولت للمرتب",
  write_off: "اتشالت على الشركة",
  settled: "اتسوّت",
};

export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** days until the settle-by date (negative = late) */
export function daysLeft(c: Pick<Custody, "due_on">, today = todayIso()): number {
  return Math.round((Date.parse(`${c.due_on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** what the employee may still record: what is left minus what already waits for review */
export function room(c: Pick<Custody, "left" | "pending">): number {
  return Math.max(Math.round((c.left - c.pending) * 100) / 100, 0);
}

export type BoardFilter = "all" | "open" | "late" | "review" | "requested" | "closed";
export const BOARD_FILTERS: [BoardFilter, string][] = [
  ["all", "الكل"],
  ["open", "مفتوحة"],
  ["late", "متأخرة"],
  ["review", "فيها بنود للمراجعة"],
  ["requested", "لسه ما اتصرفتش"],
  ["closed", "اتقفلت"],
];

export function matchesBoard(c: Custody, f: BoardFilter): boolean {
  switch (f) {
    case "all":
      return true;
    case "open":
      return c.status === "open";
    case "late":
      return c.overdue;
    case "review":
      return c.pending_count > 0;
    case "requested":
      return c.status === "requested" || c.status === "approved";
    case "closed":
      return ["settled", "to_salary", "written_off", "rejected", "cancelled"].includes(c.status);
  }
}

const fold = (s: string) =>
  s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").trim();

export function filterBoard(rows: readonly Custody[], f: BoardFilter, q: string, user: string): Custody[] {
  const t = fold(q);
  return rows.filter(
    (c) =>
      matchesBoard(c, f) &&
      (!user || c.user_id === user) &&
      (!t || fold(`${c.ref} ${c.user_name ?? ""} ${c.purpose} ${c.request_ref ?? ""}`).includes(t)),
  );
}

export function boardTotals(rows: readonly Custody[], today = todayIso()) {
  const month = today.slice(0, 7);
  const t = { open: 0, openCount: 0, late: 0, lateCount: 0, review: 0, reviewCount: 0, givenMonth: 0, givenMonthCount: 0 };
  for (const c of rows) {
    if (c.status === "open") {
      t.open += c.left;
      t.openCount++;
    }
    if (c.overdue) {
      t.late += c.left;
      t.lateCount++;
    }
    if (c.pending_count > 0) {
      t.review += c.pending;
      t.reviewCount += c.pending_count;
    }
    if (c.given_on && c.given_on.slice(0, 7) === month) {
      t.givenMonth += c.amount;
      t.givenMonthCount++;
    }
  }
  return t;
}
