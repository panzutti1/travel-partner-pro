// «متابعة التحصيل» in the owner's reference look (2026-12-05): pure helpers for the board — one row per customer and
// currency, the aging buckets, the five cards, filters and sorting. Money comes only from `receivables()` (unchanged:
// due − confirmed paid − planned at the supplier, the opening balance still owed as its own line) and the confirmed
// collections of `receivables_meta`. A booking's money is due by its first service day (the existing rule, `days_late`
// = today − that day); an opening balance from its entry day.
import type { CollectionNote, Receivable } from "./model";
import type { ReceivablesMeta } from "./api";

export type Age = "not_due" | "soon" | "late7" | "late30" | "late30p";

/** the four groups of the reference plus «متأخر لحد 7 أيام», so no late money falls between two groups */
export const AGES: {
  key: Age;
  label: string;
  short: string;
  tone: "good" | "warn" | "orange" | "bad" | "amber";
}[] = [
  { key: "not_due", label: "غير مستحق بعد", short: "غير مستحق", tone: "good" },
  { key: "soon", label: "مستحق خلال 7 أيام", short: "خلال 7 أيام", tone: "warn" },
  { key: "late7", label: "متأخر لحد 7 أيام", short: "متأخر ≤ 7", tone: "amber" },
  { key: "late30", label: "متأخر من 8 لـ 30 يوم", short: "متأخر 8 – 30", tone: "orange" },
  { key: "late30p", label: "متأخر أكتر من 30 يوم", short: "متأخر > 30", tone: "bad" },
];

/** days_late: > 0 late, 0 due today, < 0 days left (null = no date → not due yet) */
export function ageOf(daysLate: number | null): Age {
  if (daysLate === null) return "not_due";
  if (daysLate > 30) return "late30p";
  if (daysLate > 7) return "late30";
  if (daysLate > 0) return "late7";
  if (daysLate >= -7) return "soon";
  return "not_due";
}

export const SEGMENT_WORD: Record<string, string> = {
  travel_agency: "شركة سياحة",
  staff_travel: "شركة لموظفيها",
  authority: "هيئة",
  individual: "فرد",
  unclassified: "شركة",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export type BoardBooking = Receivable & {
  created_on: string | null;
  seller_name: string | null;
  age: Age;
};

export type BoardRow = {
  key: string;
  customer_id: string | null;
  name: string;
  phone: string | null;
  segment: string;
  payment_mode: string | null;
  currency: string;
  total: number;
  /** pending confirmation part (shown, and left out with «من غير اللي لسه ماتأكدتش») */
  tentative: number;
  ages: Record<Age, number>;
  /** the worst booking: most days late, else the nearest due day */
  worst: number | null;
  status: "late" | "soon" | "not_due";
  bookings: BoardBooking[];
  /** real bookings (the opening balance line is not a booking) */
  bookingCount: number;
  lastContact: CollectionNote | null;
  promise: CollectionNote | null;
  /** the seller of his biggest open booking */
  owner: string | null;
  owners: string[];
  collected: number;
  collectedPrev: number;
};

export function buildBoard(
  rows: readonly Receivable[],
  meta: ReceivablesMeta | undefined,
  notes: readonly CollectionNote[],
  today: string,
): BoardRow[] {
  const seg = new Map((meta?.customers ?? []).map((c) => [c.id, c.segment]));
  const bk = new Map((meta?.bookings ?? []).map((b) => [b.id, b]));
  const got = new Map((meta?.collected ?? []).map((c) => [`${c.customer}|${c.currency}`, c]));
  const m = new Map<string, BoardRow>();
  for (const r of rows) {
    const key = `${r.customer_id ?? "-"}|${r.currency}`;
    let c = m.get(key);
    if (!c) {
      const mine = notes.filter((n) => n.party_id === r.customer_id);
      const g = got.get(key);
      c = {
        key,
        customer_id: r.customer_id,
        name: r.customer_name ?? "—",
        phone: r.phone,
        segment: (r.customer_id && seg.get(r.customer_id)) || "unclassified",
        payment_mode: r.payment_mode,
        currency: r.currency,
        total: 0,
        tentative: 0,
        ages: { not_due: 0, soon: 0, late7: 0, late30: 0, late30p: 0 },
        worst: null,
        status: "not_due",
        bookings: [],
        bookingCount: 0,
        lastContact: mine[0] ?? null,
        promise: mine.find((n) => n.kind === "promise" && (n.promised_date ?? "") >= today) ?? null,
        owner: null,
        owners: [],
        collected: g?.amount ?? 0,
        collectedPrev: g?.prev ?? 0,
      };
      m.set(key, c);
    }
    const age = ageOf(r.days_late);
    const b = r.reservation_id ? bk.get(r.reservation_id) : undefined;
    c.ages[age] = r2(c.ages[age] + r.outstanding);
    c.total = r2(c.total + r.outstanding);
    if (r.status === "pending_confirmation") c.tentative = r2(c.tentative + r.outstanding);
    if (r.reservation_id) c.bookingCount++;
    c.bookings.push({
      ...r,
      created_on: b?.created_on ?? null,
      seller_name: b?.seller_name ?? null,
      age,
    });
  }
  for (const c of m.values()) {
    const late = c.bookings.filter((b) => (b.days_late ?? -1) > 0);
    if (late.length) {
      c.status = "late";
      c.worst = Math.max(...late.map((b) => b.days_late ?? 0));
    } else {
      const soonest = c.bookings
        .map((b) => b.days_late)
        .filter((d): d is number => d !== null)
        .sort((a, b) => b - a)[0];
      c.worst = soonest ?? null;
      c.status = soonest !== undefined && soonest >= -7 ? "soon" : "not_due";
    }
    const by = new Map<string, number>();
    for (const b of c.bookings)
      if (b.seller_name) by.set(b.seller_name, (by.get(b.seller_name) ?? 0) + b.outstanding);
    const sorted = [...by.entries()].sort((a, b) => b[1] - a[1]);
    c.owner = sorted[0]?.[0] ?? null;
    c.owners = sorted.map((x) => x[0]);
    c.bookings.sort((a, b) => (b.days_late ?? -9999) - (a.days_late ?? -9999));
  }
  return [...m.values()];
}

/** «عميل محتاج متابعة»: late money and nobody reached him in the last 7 days */
export function needsFollow(c: BoardRow, today: string): boolean {
  if (c.status !== "late") return false;
  if (c.promise) return false;
  if (!c.lastContact) return true;
  return daysBetween(c.lastContact.created_at.slice(0, 10), today) > 7;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export type BoardStatus = "" | "late" | "soon" | "not_due" | "promise" | "follow";
export const STATUS_OPTIONS: [BoardStatus, string][] = [
  ["", "حالة التحصيل"],
  ["late", "متأخر"],
  ["soon", "مستحق قريباً"],
  ["not_due", "غير مستحق بعد"],
  ["promise", "وعد بالدفع"],
  ["follow", "بحاجة لمتابعة"],
];

export type BoardFilters = {
  q: string;
  status: BoardStatus;
  age: Age | "";
  segment: string;
  owner: string;
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ً-ْ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const digits = (s: string) => s.replace(/\D/g, "");

export function filterBoard(list: readonly BoardRow[], f: BoardFilters, today: string): BoardRow[] {
  const q = fold(f.q);
  const qd = digits(f.q);
  return list.filter((c) => {
    if (f.segment && c.segment !== f.segment) return false;
    if (f.owner && !c.owners.includes(f.owner)) return false;
    if (f.age && !(c.ages[f.age] > 0.004)) return false;
    if (f.status === "promise" && !c.promise) return false;
    if (f.status === "follow" && !needsFollow(c, today)) return false;
    if (
      (f.status === "late" || f.status === "soon" || f.status === "not_due") &&
      c.status !== f.status
    )
      return false;
    if (!q) return true;
    if (fold(c.name).includes(q)) return true;
    if (qd.length >= 3 && digits(c.phone ?? "").includes(qd)) return true;
    return c.bookings.some((b) => fold(b.ref).includes(q) || fold(b.title ?? "").includes(q));
  });
}

export type BoardSort = "name" | "bookings" | "total" | "status" | "contact" | "owner";

/** «الحالة»: the latest first, then the nearest due */
const statusRank = (c: BoardRow) => (c.worst === null ? -100000 : c.worst);

export function sortBoard(
  list: readonly BoardRow[],
  key: BoardSort,
  dir: "asc" | "desc",
): BoardRow[] {
  const s = dir === "asc" ? 1 : -1;
  const val = (c: BoardRow): number | string =>
    key === "name"
      ? c.name
      : key === "bookings"
        ? c.bookingCount
        : key === "total"
          ? c.total
          : key === "status"
            ? statusRank(c)
            : key === "contact"
              ? (c.lastContact?.created_at ?? "")
              : (c.owner ?? "");
  return [...list].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const d =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ar");
    return d * s || b.total - a.total;
  });
}

/** the five cards and the aging analysis over the customers shown */
export function boardTotals(list: readonly BoardRow[], today: string) {
  const ages: Record<Age, number> = { not_due: 0, soon: 0, late7: 0, late30: 0, late30p: 0 };
  let total = 0;
  let collected = 0;
  let collectedPrev = 0;
  let follow = 0;
  for (const c of list) {
    total = r2(total + c.total);
    for (const a of AGES) ages[a.key] = r2(ages[a.key] + c.ages[a.key]);
    collected = r2(collected + c.collected);
    collectedPrev = r2(collectedPrev + c.collectedPrev);
    if (needsFollow(c, today)) follow++;
  }
  return {
    total,
    ages,
    late: r2(ages.late30 + ages.late30p),
    lateAll: r2(ages.late7 + ages.late30 + ages.late30p),
    soon: ages.soon,
    collected,
    collectedPrev,
    /** % change vs the period before; null when there was nothing before to compare with */
    collectedChange:
      collectedPrev > 0 ? Math.round(((collected - collectedPrev) / collectedPrev) * 100) : null,
    follow,
    customers: list.length,
  };
}

/** the status pill of a row: «متأخر (22 يوم)», «مستحق خلال 3 أيام», «مستحق اليوم», «غير مستحق بعد» */
export function statusText(c: Pick<BoardRow, "status" | "worst">): string {
  if (c.status === "late") return `متأخر (${c.worst} يوم)`;
  if (c.status === "soon")
    return c.worst === 0
      ? "مستحق اليوم"
      : `مستحق خلال ${-(c.worst ?? 0)} ${-(c.worst ?? 0) <= 10 ? "أيام" : "يوم"}`;
  return c.worst === null ? "غير مستحق بعد" : `مستحق بعد ${-c.worst} يوم`;
}

/** share of the whole, one decimal (0 when the whole is 0) */
export const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 1000) / 10 : 0);

/** this month in Cairo, as the period's default */
export function monthStart(today: string): string {
  return `${today.slice(0, 8)}01`;
}
