// «شيت الحجوزات»: filters, sorting, totals and the CSV export of the booking board — pure helpers.
import type { BoardRow } from "./api";
import { SECTION_ORDER, SERVICE_KINDS, tabOf, type SectionKey, type ServiceKindKey } from "./model";

/** hotel, or the service kind (flight, visa, …) */
export const typeOf = (r: Pick<BoardRow, "kind" | "service_kind">): string =>
  r.kind === "hotel" ? "hotel" : (r.service_kind ?? "other");

export const typeLabel = (t: string): string =>
  t === "hotel" ? "فندق" : t in SERVICE_KINDS ? SERVICE_KINDS[t as ServiceKindKey] : "خدمة";

export type PayFilter = "" | "unpaid" | "part" | "paid" | "over";
export type AlertFilter = "" | "names" | "pending" | "rejected" | "credit";
export type DateField = "start" | "created";

export type SheetFilters = {
  type: string;
  dateField: DateField;
  from: string;
  to: string;
  pay: PayFilter;
  staff: string;
  mode: "" | "cash" | "credit";
  alert: AlertFilter;
  currency: string;
};

export const emptyFilters = (): SheetFilters => ({
  type: "",
  dateField: "start",
  from: "",
  to: "",
  pay: "",
  staff: "",
  mode: "",
  alert: "",
  currency: "",
});

export const activeFilters = (f: SheetFilters): number =>
  [f.type, f.from, f.to, f.pay, f.staff, f.mode, f.alert, f.currency].filter(Boolean).length;

export function payState(
  r: Pick<BoardRow, "due" | "paid" | "outstanding">,
): Exclude<PayFilter, ""> {
  if (r.outstanding < 0) return "over";
  if (r.paid <= 0 && r.due > 0) return "unpaid";
  if (r.outstanding > 0) return "part";
  return "paid";
}

export const PAY_LABEL: Record<Exclude<PayFilter, "">, string> = {
  unpaid: "مش مدفوع",
  part: "مدفوع جزء",
  paid: "مدفوع كامل",
  over: "زيادة للعميل",
};

export const ALERT_LABEL: Record<Exclude<AlertFilter, "">, string> = {
  names: "أسماء ناقصة",
  pending: "تحويل مستني الحسابات",
  rejected: "تحويل مرفوض",
  credit: "تجاوز الحد الائتماني",
};

export function alertsOf(r: BoardRow): Exclude<AlertFilter, "">[] {
  const a: Exclude<AlertFilter, "">[] = [];
  if (!r.names_complete && r.stage !== "cancelled") a.push("names");
  if (r.pending_transfers > 0) a.push("pending");
  if (r.rejected_transfers > 0 && r.outstanding > 0) a.push("rejected");
  if (r.credit_hold) a.push("credit");
  return a;
}

// ------------------------------------------------------------------ one row per booking
export type Money = {
  currency: string;
  due: number;
  paid: number;
  outstanding: number;
  /** planned above the booking, not paid yet (owner 2026-12-16): «المتبقي» on the lists = outstanding + extra */
  extra?: number;
};

/** «المتبقي» as the lists show it: what is owed + the planned extra still expected. */
export const leftWithExtra = (m: Pick<Money, "outstanding" | "extra">) =>
  r2(m.outstanding + (m.outstanding >= -0.005 ? (m.extra ?? 0) : 0));

/** One booking = every service booked together (same `group_id`), or a single service. */
export type SheetRow = {
  key: string;
  /** the service that sets the booking's stage: the least advanced one */
  lead: BoardRow;
  /** its services, by date */
  members: BoardRow[];
  section: string;
  start: string;
  end: string;
  money: Money[];
};

const rank = (r: BoardRow) => {
  const t = tabOf(r.section);
  return t === "cancelled" ? 99 : SECTION_ORDER.indexOf(t);
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export function groupBoard(rows: readonly BoardRow[]): SheetRow[] {
  const by = new Map<string, BoardRow[]>();
  for (const r of rows) {
    const k = r.group_id ?? r.reservation_id;
    const list = by.get(k);
    if (list) list.push(r);
    else by.set(k, [r]);
  }
  return [...by.entries()].map(([key, list]) => {
    const members = [...list].sort(
      (a, b) =>
        (a.start_date ?? "").localeCompare(b.start_date ?? "") || a.ref.localeCompare(b.ref),
    );
    const live = members.filter((m) => m.stage !== "cancelled");
    const lead = [...(live.length ? live : members)].sort((a, b) => rank(a) - rank(b))[0]!;
    const money = new Map<string, Money>();
    const debts = new Map<string, number>();
    for (const m of live.length ? live : members) {
      const t = money.get(m.currency) ?? { currency: m.currency, due: 0, paid: 0, outstanding: 0 };
      t.due = r2(t.due + m.due);
      t.paid = r2(t.paid + m.paid);
      t.outstanding = r2(t.outstanding + m.outstanding);
      if (m.extra && m.stage !== "cancelled") t.extra = r2((t.extra ?? 0) + m.extra);
      // the group's debt with no date is one figure for the whole booking (`plan_debt_left`)
      if (m.debt && m.stage !== "cancelled")
        debts.set(m.currency, Math.max(debts.get(m.currency) ?? 0, m.debt));
      money.set(m.currency, t);
    }
    // a planned extra covers the debt with no date first (owner 2026-12-19, R26-00097): the extra paid becomes his
    // balance and the auto-offset spends it on the debt, so «المتبقي» = what he will really pay
    for (const t of money.values()) {
      const d = Math.min(debts.get(t.currency) ?? 0, Math.max(0, t.outstanding));
      if (t.extra && d > 0) t.extra = r2(t.extra - Math.min(t.extra, d));
    }
    return {
      key,
      lead,
      members,
      section: live.length ? lead.section : "cancelled",
      start: members.reduce(
        (x, m) => ((m.start_date ?? "") < x ? (m.start_date ?? "") : x),
        members[0]!.start_date ?? "",
      ),
      end: members.reduce(
        (x, m) => ((m.end_date ?? "") > x ? (m.end_date ?? "") : x),
        members[0]!.end_date ?? "",
      ),
      money: [...money.values()],
    };
  });
}

export const groupTypes = (g: SheetRow) => [...new Set(g.members.map(typeOf))];
export const groupPay = (g: SheetRow) =>
  payState({
    due: g.money.reduce((a, m) => a + m.due, 0),
    paid: g.money.reduce((a, m) => a + m.paid, 0),
    outstanding: g.money.reduce((a, m) => a + m.outstanding, 0),
  });
export const groupAlerts = (g: SheetRow) => [
  ...new Set(g.members.filter((m) => m.stage !== "cancelled").flatMap(alertsOf)),
];

const dayOf = (g: SheetRow, f: DateField) =>
  f === "created" ? (g.lead.created_at ?? "").slice(0, 10) : g.start;

export function filterRows(rows: readonly SheetRow[], f: SheetFilters): SheetRow[] {
  return rows.filter((g) => {
    if (f.type && !groupTypes(g).includes(f.type)) return false;
    const d = dayOf(g, f.dateField);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.pay && groupPay(g) !== f.pay) return false;
    if (f.staff && !g.members.some((m) => (m.created_by_name ?? "") === f.staff)) return false;
    if (f.mode && g.lead.customer_mode !== f.mode) return false;
    if (f.alert && !groupAlerts(g).includes(f.alert)) return false;
    if (f.currency && !g.money.some((m) => m.currency === f.currency)) return false;
    return true;
  });
}

/** Read-only priority views: all dates use Cairo calendar days, never browser-local dates. */
export type BookingPriority = "all" | "newest" | "upcoming" | "due_soon" | "unpaid";
export const PRIORITY_LABELS: Record<BookingPriority, string> = {
  all: "كل الحجوزات",
  newest: "أحدث الحجوزات",
  upcoming: "أقرب وصول",
  due_soon: "وصول قريب وعليه تحصيل",
  unpaid: "حجوزات عليها تحصيل",
};
export const UPCOMING_DAYS = 7;

export const hasOutstanding = (g: SheetRow): boolean => g.money.some((m) => m.outstanding > 0);

/** Earliest forthcoming service date from live services, even in multi-service bookings. */
export function nextServiceDate(g: SheetRow, today: string): string | null {
  return (
    g.members
      .filter((m) => m.stage !== "cancelled" && !!m.start_date && m.start_date >= today)
      .map((m) => m.start_date!)
      .sort()[0] ?? null
  );
}

export function isUpcoming(g: SheetRow, today: string, days = UPCOMING_DAYS): boolean {
  const next = nextServiceDate(g, today);
  if (!next) return false;
  const start = new Date(`${today}T00:00:00Z`).getTime();
  const end = new Date(`${next}T00:00:00Z`).getTime();
  return end >= start && end - start <= days * 86_400_000;
}

const latestCreatedAt = (g: SheetRow): string =>
  g.members.reduce(
    (latest, m) => ((m.created_at ?? "") > latest ? (m.created_at ?? "") : latest),
    "",
  );

export function prioritizeRows(
  rows: readonly SheetRow[],
  priority: BookingPriority,
  today: string,
): SheetRow[] {
  const active = rows.filter((g) => inView(g, "open"));
  const selected =
    priority === "all" || priority === "newest"
      ? rows
      : priority === "unpaid"
        ? active.filter(hasOutstanding)
        : active.filter(
            (g) => isUpcoming(g, today) && (priority !== "due_soon" || hasOutstanding(g)),
          );
  if (priority === "newest") {
    return [...selected].sort(
      (a, b) =>
        latestCreatedAt(b).localeCompare(latestCreatedAt(a)) ||
        a.lead.ref.localeCompare(b.lead.ref),
    );
  }
  if (priority === "upcoming" || priority === "due_soon") {
    return [...selected].sort(
      (a, b) =>
        (nextServiceDate(a, today) ?? "9999").localeCompare(nextServiceDate(b, today) ?? "9999") ||
        latestCreatedAt(b).localeCompare(latestCreatedAt(a)),
    );
  }
  if (priority === "unpaid") {
    return [...selected].sort(
      (a, b) =>
        (nextServiceDate(a, today) ?? "9999").localeCompare(nextServiceDate(b, today) ?? "9999") ||
        latestCreatedAt(b).localeCompare(latestCreatedAt(a)),
    );
  }
  return sortRows(selected, { key: "start", dir: 1 });
}

export type SortKey =
  "ref" | "customer" | "type" | "start" | "due" | "paid" | "outstanding" | "created";
export type Sort = { key: SortKey; dir: 1 | -1 };

const sum = (g: SheetRow, k: "due" | "paid" | "outstanding") =>
  g.money.reduce((a, m) => a + m[k], 0);
const sortVal = (g: SheetRow, k: SortKey): string | number => {
  switch (k) {
    case "ref":
      return g.lead.ref;
    case "customer":
      return g.lead.customer_name;
    case "type":
      return groupTypes(g).map(typeLabel).join(" ");
    case "start":
      return g.start;
    case "due":
    case "paid":
      return sum(g, k);
    case "outstanding":
      return g.money.reduce((a, m) => a + leftWithExtra(m), 0);
    case "created":
      return g.lead.created_at ?? "";
  }
};

export function sortRows(rows: readonly SheetRow[], s: Sort): SheetRow[] {
  return [...rows].sort((a, b) => {
    const x = sortVal(a, s.key);
    const y = sortVal(b, s.key);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ar");
    return c * s.dir || a.lead.ref.localeCompare(b.lead.ref);
  });
}

/** Sums per currency: total, paid, remaining, and how many bookings. */
export function sheetTotals(rows: readonly SheetRow[]) {
  const by: Record<string, { due: number; paid: number; outstanding: number; n: number }> = {};
  for (const g of rows)
    for (const m of g.money) {
      const t = (by[m.currency] ??= { due: 0, paid: 0, outstanding: 0, n: 0 });
      t.due = r2(t.due + m.due);
      t.paid = r2(t.paid + m.paid);
      t.outstanding = r2(t.outstanding + leftWithExtra(m));
      t.n += 1;
    }
  return by;
}

/** Tab badges: bookings (not services) per stage. */
export function groupCounts(rows: readonly SheetRow[]): Record<SectionKey, number> {
  const c = Object.fromEntries(SECTION_ORDER.map((k) => [k, 0])) as Record<SectionKey, number>;
  for (const g of rows) {
    const t = tabOf(g.section);
    if (t !== "cancelled" && t !== "done") c[t] += 1;
  }
  return c;
}

/** What the bookings page shows: «الشغالة» = every live booking not finished yet, or one stage. */
export type BookingView = "open" | SectionKey;
export function inView(g: Pick<SheetRow, "section">, view: BookingView): boolean {
  const t = tabOf(g.section);
  if (t === "cancelled") return false;
  return view === "open" ? t !== "done" : t === view;
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV for Excel (UTF-8 with BOM so Arabic opens right): one line per booking. */
export function sheetCsv(rows: readonly SheetRow[]): string {
  const head = [
    "رقم الحجز",
    "الخدمات",
    "العميل",
    "التليفون",
    "التفاصيل",
    "من",
    "إلى",
    "العملة",
    "الإجمالي",
    "المدفوع",
    "المتبقي",
    "حالة الدفع",
    "أرقام التأكيد",
    "تنبيهات",
    "أنشأه",
    "تاريخ الإنشاء",
  ];
  const lines = rows.flatMap((g) =>
    (g.money.length
      ? g.money
      : [{ currency: g.lead.currency, due: 0, paid: 0, outstanding: 0 }]
    ).map((m) =>
      [
        g.members.map((x) => x.ref).join(" + "),
        groupTypes(g).map(typeLabel).join(" + "),
        g.lead.customer_name,
        g.lead.customer_phone,
        g.members.map((x) => `${typeLabel(typeOf(x))}: ${x.title}`).join(" | "),
        g.start,
        g.end,
        m.currency,
        m.due,
        m.paid,
        leftWithExtra(m),
        PAY_LABEL[groupPay(g)],
        g.members
          .map((x) => x.confirmation_no)
          .filter(Boolean)
          .join(" / "),
        groupAlerts(g)
          .map((a) => ALERT_LABEL[a])
          .join(" / "),
        g.lead.created_by_name,
        (g.lead.created_at ?? "").slice(0, 10),
      ]
        .map(cell)
        .join(","),
    ),
  );
  return "﻿" + [head.map(cell).join(","), ...lines].join("\r\n");
}

/**
 * Services whose start day has passed while still waiting for the hotel / supplier (owner 2026-11-29):
 * either nobody marked the confirmation, or the guest never went (cancel / no-show).
 */
export function staleUnconfirmed(
  members: readonly Pick<BoardRow, "stage" | "start_date">[],
  today: string,
): number {
  return members.filter(
    (m) =>
      (m.stage === "awaiting" || m.stage === "hotel_confirmation") &&
      !!m.start_date &&
      m.start_date < today,
  ).length;
}
