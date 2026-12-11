// «مركز الموافقات» (owner 2026-11-30): every queue that waits for the general manager, flattened into one list
// of requests (pure helpers: categories, rows, priority, filters, sorting, KPIs). The categories are the real
// queues of the system (owner: «لو في حاجات مش موجودة في الفئات … زودها»), not the names of the design.
import type { Overpaid } from "@/features/cancellations/api";
import type { GmInbox, InboxCheck } from "./api";
import type { Cheque } from "@/features/cheques/api";
import type { SupplierCheque } from "@/features/cheques/supplier-api";

export type CatKey =
  | "transfers"
  | "checks"
  | "cashbox"
  | "bills"
  | "overpaid"
  | "prices"
  | "credit"
  | "checkin_ex"
  | "rooms"
  | "early_exits"
  | "cancels"
  | "late_pay"
  | "leaves"
  | "attendance"
  | "admin"
  | "cheques"
  | "cheque_in";

export type CatGroup = "money" | "bookings" | "arrival" | "staff";
export const GROUP_LABEL: Record<CatGroup, string> = {
  money: "الفلوس",
  bookings: "الحجوزات",
  arrival: "الوصول والإلغاء",
  staff: "الموظفين والإدارة",
};

/** The sidebar, in order: only what waits for the general manager himself (owner 2026-11-30: «الطلبات اللي
 *  معمولة للمدير العام بس»). Found in the data: transfer requests, check-in exceptions, prices under the minimum
 *  and price amendments, payroll / budget / year close are GM-only; cancels, no-show rooms, early exits, credit
 *  over the limit and the customer's extra money are decided by the GM (or finance); a supplier bill above the
 *  booking cost is the GM's. Transfer checks, cashbox, ordinary bills and late payments (an alert) are other
 *  people's work and stay on their own pages; leaves / attendance joined on 2026-12-11 (owner). */
export const CATS: { key: CatKey; label: string; group: CatGroup; warn?: boolean }[] = [
  { key: "transfers", label: "طلبات التحويل", group: "money" },
  { key: "prices", label: "موافقات الأسعار", group: "bookings" },
  { key: "cancels", label: "طلبات الإلغاء", group: "arrival" },
  { key: "checkin_ex", label: "استثناء تسكين", group: "arrival" },
  { key: "rooms", label: "غرف لم تسكن", group: "arrival" },
  { key: "early_exits", label: "خروج مبكر", group: "arrival" },
  { key: "credit", label: "تجاوز حد الائتمان", group: "bookings" },
  { key: "overpaid", label: "فلوس زيادة للعميل", group: "money" },
  { key: "bills", label: "فواتير فوق التكلفة", group: "money" },
  { key: "admin", label: "المرتبات والموازنة وقفل السنة", group: "staff" },
  { key: "cheques", label: "قرارات الشيكات", group: "money" },
  // owner 2026-12-11 («كان عندي طلب أجازة … ما جاليش»): the employees' leaves and attendance excuses wait for the
  // GM too (he or the employee's manager decides) — before they showed only in the «الموظفين» tab
  { key: "leaves", label: "طلبات الإجازة", group: "staff" },
  { key: "attendance", label: "الحضور والانصراف بعذر", group: "staff" },
];

/** «الحسابات» tab (owner 2026-11-30: the same page with the finance words): exactly the queues that tab already
 *  shows — transfer checks, cashbox collections, supplier bills (all of them) and the budget / payroll / year close
 *  approvals. Nothing added. */
export const FIN_CATS: { key: CatKey; label: string; group: CatGroup; warn?: boolean }[] = [
  { key: "checks", label: "تأكيد التحويلات", group: "money" },
  { key: "cashbox", label: "تحصيل الخزنة", group: "money" },
  { key: "cheque_in", label: "استلام الشيكات", group: "money" },
  { key: "bills", label: "فواتير الموردين", group: "money" },
  { key: "admin", label: "الموازنة والمرتبات وقفل السنة", group: "staff" },
];

/** «الحجوزات» tab: the queues that tab already shows — check-in exceptions, prices under the minimum / amendments,
 *  credit customers over the limit and the late instalments (an alert). Nothing added. */
export const BOOK_CATS: { key: CatKey; label: string; group: CatGroup; warn?: boolean }[] = [
  { key: "checkin_ex", label: "استثناء تسكين", group: "arrival" },
  { key: "prices", label: "موافقات الأسعار", group: "bookings" },
  { key: "credit", label: "تجاوز حد الائتمان", group: "bookings" },
  { key: "late_pay", label: "دفعات متأخرة", group: "bookings", warn: true },
];

/** «الموظفين» tab: leave requests and attendance to confirm — the queues that tab already shows. */
export const HR_CATS: { key: CatKey; label: string; group: CatGroup; warn?: boolean }[] = [
  { key: "leaves", label: "الإجازات", group: "staff" },
  { key: "attendance", label: "الحضور والانصراف", group: "staff" },
];

export type Scope = "gm" | "finance" | "bookings" | "hr";
export const scopeCats = (scope: Scope) =>
  scope === "finance"
    ? FIN_CATS
    : scope === "bookings"
      ? BOOK_CATS
      : scope === "hr"
        ? HR_CATS
        : CATS;

const GM_CATS = new Set<CatKey>(CATS.map((c) => c.key));
const FIN_SET = new Set<CatKey>(FIN_CATS.map((c) => c.key));
const BOOK_SET = new Set<CatKey>(BOOK_CATS.map((c) => c.key));
const HR_SET = new Set<CatKey>(HR_CATS.map((c) => c.key));

/** Keep only the requests that wait for the general manager (bills: only the ones above the booking cost). */
export function forGm(items: readonly ApprovalItem[]): ApprovalItem[] {
  return items.filter(
    (it) =>
      GM_CATS.has(it.cat) &&
      (it.cat !== "bills" || Boolean((it.raw as { gm_only?: boolean } | null)?.gm_only)),
  );
}

/** The requests of a page: the GM's own, or one desk tab's queues. */
export function forScope(items: readonly ApprovalItem[], scope: Scope): ApprovalItem[] {
  if (scope === "finance") return items.filter((it) => FIN_SET.has(it.cat));
  if (scope === "bookings") return items.filter((it) => BOOK_SET.has(it.cat));
  if (scope === "hr") return items.filter((it) => HR_SET.has(it.cat));
  return forGm(items);
}

export type Priority = "urgent" | "medium" | "normal";
export const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: "عاجل",
  medium: "متوسط",
  normal: "عادي",
};
export type ItemStatus = "pending" | "disputed" | "warning";
export const STATUS_LABEL: Record<ItemStatus, string> = {
  pending: "مستني قرار",
  disputed: "معترض عليها",
  warning: "تنبيه",
};

export type ApprovalItem = {
  key: string;
  cat: CatKey;
  /** what the request is, in the type column */
  type: string;
  /** who asked (null when the system raised it) */
  by: string | null;
  ref: string | null;
  /** customer / supplier / employee it is about */
  party: string | null;
  amount: number | null;
  currency: string | null;
  /** when it was asked (ISO) */
  at: string;
  /** the service / leave day it concerns, if any (YYYY-MM-DD) */
  day: string | null;
  reason: string;
  status: ItemStatus;
  reservationId: string | null;
  /** the queue's own record(s), for the decision card */
  raw: unknown;
};

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const d10 = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 10) : null);

/** One bank transfer that paid several bookings is a receipt per booking (same transfer number): ONE request. */
export function groupChecks(rows: readonly InboxCheck[]): InboxCheck[][] {
  const out: InboxCheck[][] = [];
  const at = new Map<string, InboxCheck[]>();
  for (const c of rows) {
    const ref = (c.transfer_ref ?? "").trim();
    if (c.kind !== "transfer" || !ref) {
      out.push([c]);
      continue;
    }
    const key = [ref, c.account ?? "", c.doc_date, c.customer ?? "", c.currency].join("|");
    const g = at.get(key);
    if (g) g.push(c);
    else {
      const n = [c];
      at.set(key, n);
      out.push(n);
    }
  }
  return out;
}

/** Every request of the inbox (+ finance's overpaid queue) as one row. */
export function toItems(
  d: GmInbox,
  overpaid: readonly Overpaid[] = [],
  chq: {
    queue?: readonly Cheque[];
    registered?: readonly Cheque[];
    supplier?: readonly SupplierCheque[];
  } = {},
): ApprovalItem[] {
  const out: ApprovalItem[] = [];
  // phase 2 (owner 2026-11-30): our cheques to suppliers and endorsements wait for the GM
  for (const s of chq.supplier ?? [])
    out.push({
      key: `sq:${s.id}`,
      cat: "cheques",
      type:
        s.status === "bounced"
          ? "شيك لمورد ارتد — قرارك"
          : s.kind === "endorsed"
            ? "تظهير شيك عميل لمورد"
            : "شيك لمورد",
      by: s.by,
      ref: s.ref,
      party: s.party,
      amount: s.amount,
      currency: s.currency,
      at: s.at,
      day: s.due_date,
      reason:
        s.status === "bounced"
          ? `${s.kind === "endorsed" ? `شيك العميل ${s.customer ?? ""} المظهّر` : `شيكنا من ${s.account ?? ""}`} رقم ${s.cheque_no} ارتد${s.bounced_on ? ` يوم ${s.bounced_on}` : ""}${s.status_note ? ` — ${s.status_note}` : ""}${s.bounce_count > 1 ? ` (المرة ${s.bounce_count})` : ""}${s.booking ? ` — حجز ${s.booking}` : " — حساب المورد"}`
          : s.kind === "endorsed"
            ? `شيك العميل ${s.customer ?? ""} رقم ${s.cheque_no} (${s.bank}) تاريخه ${s.due_date}${s.booking ? ` — حجز ${s.booking}` : " — حساب المورد"}${s.note ? `\n${s.note}` : ""}`
            : `شيك ${s.cheque_no} من ${s.account ?? ""} تاريخه ${s.due_date}، يُصرف لأمر ${s.payee}${s.booking ? ` — حجز ${s.booking}` : " — حساب المورد"}${s.note ? `\n${s.note}` : ""}`,
      status: "pending",
      reservationId: s.reservation_id,
      raw: s,
    });
  // «الشيكات» (owner 2026-11-30): the GM's early deposits and bounced cheques; finance's cheques to receive (one
  // request per handover = batch)
  for (const c of chq.queue ?? [])
    out.push({
      key: `cq:${c.id}`,
      cat: "cheques",
      type: c.status === "in_hand" ? "إيداع شيك قبل ميعاده" : "شيك مرتد — قرارك",
      by: c.status === "in_hand" ? c.early_by : c.by,
      ref: c.ref,
      party: c.party,
      amount: c.amount,
      currency: c.currency,
      at: (c.status === "in_hand" ? c.early_at : c.bounced_on) ?? c.at,
      day: c.status === "in_hand" ? null : c.due_date,
      reason:
        c.status === "in_hand"
          ? `شيك ${c.cheque_no} (${c.bank}) تاريخه ${c.due_date}${c.booking ? ` — حجز ${c.booking}` : ""}\n${c.early_reason ?? ""}`
          : `شيك ${c.cheque_no} (${c.bank}) ارتد ${c.bounce_count} مرة: ${c.bounce_reason ?? ""}${c.booking ? ` — حجز ${c.booking}` : ""}`,
      status: c.status === "in_hand" ? "pending" : "disputed",
      reservationId: c.reservation_id,
      raw: c,
    });
  const batches = new Map<string, Cheque[]>();
  for (const c of chq.registered ?? []) {
    if (c.status !== "registered") continue;
    const g = batches.get(c.batch_id);
    if (g) g.push(c);
    else batches.set(c.batch_id, [c]);
  }
  for (const g of batches.values()) {
    const c = g[0]!;
    out.push({
      key: `ci:${c.batch_id}`,
      cat: "cheque_in",
      type: g.length > 1 ? `استلام ${g.length} شيكات` : "استلام شيك",
      by: c.by,
      ref: g.map((x) => x.ref).join(" + "),
      party: c.party,
      amount: Math.round(g.reduce((s, x) => s + x.amount, 0) * 100) / 100,
      currency: c.currency,
      at: c.at,
      day: null,
      reason: g
        .map((x) => `شيك ${x.cheque_no} (${x.bank}) — ${x.amount} — ${x.due_date}`)
        .join("\n"),
      status: "pending",
      reservationId: c.reservation_id,
      raw: g,
    });
  }
  for (const t of d.transfers ?? [])
    out.push({
      key: `tr:${t.id}`,
      cat: "transfers",
      type: "طلب تحويل",
      by: t.by,
      ref: t.ref,
      party: t.party ?? t.payee,
      amount: num(t.amount),
      currency: t.currency,
      at: t.at,
      day: null,
      reason: t.description ?? "",
      status: "pending",
      reservationId: t.reservation_id,
      raw: t,
    });
  for (const g of groupChecks(d.checks ?? [])) {
    const c = g[0]!;
    const cash = c.kind === "cashbox";
    out.push({
      key: `ck:${c.doc}`,
      cat: cash ? "cashbox" : "checks",
      type: cash ? "تحصيل في خزنة" : g.length > 1 ? `تحويل على ${g.length} حجوزات` : "تأكيد تحويل",
      by: c.by,
      ref: g.length > 1 ? (c.transfer_ref ?? c.ref) : c.ref,
      party: c.customer,
      amount: g.reduce((s, r) => s + Number(r.amount), 0),
      currency: c.currency,
      at: c.at,
      day: c.doc_date,
      reason: "",
      status: "pending",
      reservationId: c.reservation_id,
      raw: g,
    });
  }
  for (const b of d.bills ?? [])
    out.push({
      key: `bl:${b.id}`,
      cat: "bills",
      type: b.gm_only ? "فاتورة مورد فوق التكلفة" : "فاتورة مورد",
      by: null,
      ref: b.invoice_no || b.bill,
      party: b.supplier,
      amount: b.billed,
      currency: b.currency,
      at: b.at,
      day: null,
      reason: b.note ?? "",
      status: b.status === "disputed" ? "disputed" : "pending",
      reservationId: b.reservation_id,
      raw: b,
    });
  for (const o of overpaid)
    out.push({
      key: `op:${o.id}`,
      cat: "overpaid",
      type: "فلوس زيادة للعميل",
      by: o.by,
      ref: o.ref,
      party: o.customer,
      amount: o.amount,
      currency: o.currency,
      at: o.at,
      day: null,
      reason: o.reason,
      status: "pending",
      reservationId: o.reservation_id,
      raw: o,
    });
  for (const p of d.prices ?? []) {
    const v = p.kind === "amend" ? (p.proposed ?? p.snapshot) : p.snapshot;
    out.push({
      key: `pr:${p.id}`,
      cat: "prices",
      type: p.kind === "amend" ? "تعديل سعر حجز" : "بيع تحت الحد الأدنى",
      by: p.by,
      ref: p.ref,
      party: p.customer,
      amount: num(v?.sell),
      currency: v?.currency ?? null,
      at: p.at,
      day: d10(p.start),
      reason: p.reason,
      status: "pending",
      reservationId: p.reservation_id,
      raw: p,
    });
  }
  for (const c of d.credit ?? [])
    out.push({
      key: `cr:${c.reservation_id}`,
      cat: "credit",
      type: "تجاوز الحد الائتماني",
      by: c.by,
      ref: c.ref,
      party: c.customer,
      amount: Math.max(0, Number(c.due) - Number(c.paid)),
      currency: c.currency,
      at: c.at,
      day: d10(c.start),
      reason: c.why ?? "",
      status: "pending",
      reservationId: c.reservation_id,
      raw: c,
    });
  for (const r of d.late_pay ?? [])
    out.push({
      key: `lp:${r.reservation_id}`,
      cat: "late_pay",
      type: "دفعة عميل متأخرة",
      by: null,
      ref: r.ref,
      party: r.customer,
      amount: num(r.late_amount),
      currency: r.currency,
      at: r.first_date,
      day: null,
      reason: "",
      status: "warning",
      reservationId: r.reservation_id,
      raw: r,
    });
  for (const x of d.checkin_ex ?? [])
    out.push({
      key: `cx:${x.id}`,
      cat: "checkin_ex",
      type: "استثناء تسكين",
      by: x.by,
      ref: x.ref,
      party: x.customer,
      amount: num(x.short),
      currency: x.currency,
      at: x.at,
      day: d10(x.start),
      reason: x.reason,
      status: "pending",
      reservationId: x.reservation_id,
      raw: x,
    });
  for (const r of d.rooms ?? [])
    out.push({
      key: `ns:${r.id}`,
      cat: "rooms",
      type: "تسوية غرف لم تسكن",
      by: r.by,
      ref: r.ref,
      party: r.customer,
      amount: r.refund_amount || null,
      currency: r.currency,
      at: (r as { at?: string }).at ?? r.check_in,
      day: r.check_in,
      reason: r.reason,
      status: "pending",
      reservationId: r.reservation_id,
      raw: r,
    });
  for (const e of d.early_exits ?? [])
    out.push({
      key: `ee:${e.id}`,
      cat: "early_exits",
      type: "خروج مبكر",
      by: e.by,
      ref: e.ref,
      party: e.customer,
      amount: e.refund_amount || null,
      currency: e.currency,
      at: (e as { at?: string }).at ?? e.new_out,
      day: e.new_out,
      reason: e.reason,
      status: "pending",
      reservationId: e.reservation_id,
      raw: e,
    });
  for (const c of d.cancels ?? [])
    out.push({
      key: `cn:${c.reservation_id}`,
      cat: "cancels",
      type: "إلغاء حجز",
      by: c.by,
      ref: c.ref,
      party: c.customer,
      amount: c.kept || null,
      currency: c.currency,
      at: c.at,
      day: d10(c.start),
      reason: c.reason,
      status: "pending",
      reservationId: c.reservation_id,
      raw: c,
    });
  for (const l of d.leaves ?? [])
    out.push({
      key: `lv:${l.id}`,
      cat: "leaves",
      type: "طلب إجازة",
      by: l.who,
      ref: null,
      party: l.who,
      amount: null,
      currency: null,
      at: l.at,
      day: l.from,
      reason: l.reason,
      status: "pending",
      reservationId: null,
      raw: l,
    });
  for (const a of d.attendance ?? [])
    out.push({
      key: `at:${a.id}`,
      cat: "attendance",
      type: "حضور / انصراف بعذر",
      by: a.who,
      ref: null,
      party: a.who,
      amount: null,
      currency: null,
      at: a.in_at ?? a.out_at ?? a.day,
      day: a.day,
      reason: [a.in_reason, a.out_reason].filter(Boolean).join(" · "),
      status: "pending",
      reservationId: null,
      raw: a,
    });
  for (const b of d.budgets ?? [])
    out.push({
      key: `bg:${b.year}`,
      cat: "admin",
      type: `موازنة ${b.year}`,
      by: null,
      ref: null,
      party: null,
      amount: null,
      currency: null,
      at: b.at,
      day: null,
      reason: b.notes ?? "",
      status: "pending",
      reservationId: null,
      raw: { kind: "budget", ...b },
    });
  for (const p of d.payroll ?? [])
    out.push({
      key: `py:${p.month}`,
      cat: "admin",
      type: "مرتبات وعمولات وسلف",
      by: null,
      ref: p.month,
      party: null,
      amount: null,
      currency: null,
      at: `${p.month}-01`,
      day: null,
      reason: "",
      status: "pending",
      reservationId: null,
      raw: { kind: "payroll", ...p },
    });
  for (const y of d.year_close ?? [])
    out.push({
      key: `yc:${y.year}`,
      cat: "admin",
      type: `قفل سنة ${y.year}`,
      by: null,
      ref: null,
      party: null,
      amount: null,
      currency: null,
      at: `${y.year + 1}-01-01`,
      day: null,
      reason: "",
      status: "pending",
      reservationId: null,
      raw: { kind: "year_close", ...y },
    });
  return out;
}

const DAY = 86_400_000;
const addDays = (ymd: string, n: number) =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * Priority (owner's choice 2026-11-30, «السيستم يحسبها»): urgent = its day is today / tomorrow / already passed,
 * or it has waited 2 days or more; medium = its day within a week, or it has waited a day; normal = the rest.
 */
export function priorityOf(
  it: Pick<ApprovalItem, "at" | "day">,
  today: string,
  now: number,
): Priority {
  const waited = now - Date.parse(it.at.length === 10 ? `${it.at}T00:00:00Z` : it.at);
  if ((it.day && it.day <= addDays(today, 1)) || waited >= 2 * DAY) return "urgent";
  if ((it.day && it.day <= addDays(today, 7)) || waited >= DAY) return "medium";
  return "normal";
}

export type Filters = {
  cat: CatKey | "all";
  q: string;
  priority: Priority | "";
  status: ItemStatus | "";
  from: string;
  to: string;
};
export const emptyFilters = (): Filters => ({
  cat: "all",
  q: "",
  priority: "",
  status: "",
  from: "",
  to: "",
});

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ً-ْ]/g, "")
    .trim();

/** Search by number, requester or customer / supplier; then priority, status and the request day. */
export function filterItems(
  items: readonly ApprovalItem[],
  f: Filters,
  pri: (it: ApprovalItem) => Priority,
): ApprovalItem[] {
  const q = fold(f.q);
  return items.filter((it) => {
    if (f.cat !== "all" && it.cat !== f.cat) return false;
    if (f.priority && pri(it) !== f.priority) return false;
    if (f.status && it.status !== f.status) return false;
    const day = it.at.slice(0, 10);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (q && !fold([it.ref, it.by, it.party, it.type].filter(Boolean).join(" ")).includes(q))
      return false;
    return true;
  });
}

export type SortKey = "at" | "amount" | "priority" | "type";
const PRI_RANK: Record<Priority, number> = { urgent: 0, medium: 1, normal: 2 };
export function sortItems(
  items: readonly ApprovalItem[],
  key: SortKey,
  dir: "asc" | "desc",
  pri: (it: ApprovalItem) => Priority,
): ApprovalItem[] {
  const s = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    let c = 0;
    if (key === "at") c = a.at.localeCompare(b.at);
    else if (key === "amount") c = (a.amount ?? -1) - (b.amount ?? -1);
    else if (key === "priority") c = PRI_RANK[pri(a)] - PRI_RANK[pri(b)];
    else c = a.type.localeCompare(b.type, "ar");
    return c * s || a.at.localeCompare(b.at);
  });
}

/** Per category how many wait (every category shown, 0 included). Alerts are counted apart. */
export function catCounts(
  items: readonly ApprovalItem[],
  cats: readonly { key: CatKey }[] = CATS,
): Record<CatKey | "all", number> {
  const out = Object.fromEntries(cats.map((c) => [c.key, 0])) as Record<CatKey | "all", number>;
  out.all = 0;
  for (const it of items) {
    out[it.cat] = (out[it.cat] ?? 0) + 1;
    out.all += 1;
  }
  return out;
}

/** The KPI cards: requests to decide (alerts left out), their money per currency, urgent ones. */
export function kpis(items: readonly ApprovalItem[], pri: (it: ApprovalItem) => Priority) {
  const decide = items.filter((it) => it.status !== "warning");
  const value: Record<string, number> = {};
  for (const it of decide)
    if (it.amount && it.currency)
      value[it.currency] = Math.round(((value[it.currency] ?? 0) + it.amount) * 100) / 100;
  return {
    pending: decide.length,
    value,
    urgent: decide.filter((it) => pri(it) === "urgent").length,
  };
}

/** «+20%» against yesterday, only when yesterday had decisions (no fake comparison). */
export function vsYesterday(today: number, yesterday: number): number | null {
  if (!yesterday) return null;
  return Math.round(((today - yesterday) / yesterday) * 100);
}

/** The status badge: every request in the inbox is new, a disputed bill is under review, a late instalment an alert. */
export const STATUS_BADGE: Record<ItemStatus, { label: string; tone: "info" | "warn" }> = {
  pending: { label: "مستجد", tone: "info" },
  disputed: { label: "قيد المراجعة", tone: "warn" },
  warning: { label: "تنبيه", tone: "warn" },
};

export type ImpactRow = { label: string; value: number; tone?: "good" | "bad" };
/**
 * «الأثر المالي»: each queue its own figures, from the request itself (never another type's calculation);
 * null when the request carries no money.
 */
export function impactOf(it: ApprovalItem): { currency: string; rows: ImpactRow[] } | null {
  const r = it.raw as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const cur = it.currency ?? (typeof r["currency"] === "string" ? (r["currency"] as string) : null);
  if (!cur) return null;
  let rows: ImpactRow[] = [];
  switch (it.cat) {
    case "transfers":
    case "checks":
    case "cashbox":
    case "overpaid":
    case "cheques":
    case "cheque_in":
      rows = [{ label: "المبلغ المطلوب الآن", value: it.amount ?? 0, tone: "good" }];
      break;
    case "bills": {
      const cost = r["cost"] == null ? null : n(r["cost"]);
      rows = [
        { label: "المورد كاتب", value: n(r["billed"]) },
        ...(cost === null ? [] : [{ label: "المتسجل عندنا", value: cost }]),
        { label: "الفرق", value: n(r["over"]), tone: n(r["over"]) > 0 ? "bad" : "good" },
      ];
      break;
    }
    case "prices": {
      const p = (
        r["kind"] === "amend" ? (r["proposed"] ?? r["snapshot"]) : r["snapshot"]
      ) as Record<string, unknown>;
      rows = [
        { label: "السعر المطلوب", value: n(p?.["sell"]), tone: "good" },
        { label: "الحد الأدنى", value: n(p?.["min"]) },
        ...(p?.["cost"] != null ? [{ label: "التكلفة", value: n(p["cost"]) }] : []),
      ];
      break;
    }
    case "credit":
      rows = [
        { label: "قيمة الحجز", value: n(r["due"]) },
        { label: "المدفوع", value: n(r["paid"]) },
        { label: "الباقي عليه", value: Math.max(0, n(r["due"]) - n(r["paid"])), tone: "bad" },
      ];
      break;
    case "cancels":
      rows = [
        { label: "دفع قبل الإلغاء", value: n(r["paid"]) },
        { label: "غرامة العميل", value: n(r["customer_fee"]) },
        { label: "فلوسه عندنا", value: n(r["kept"]), tone: "good" },
      ];
      break;
    case "rooms":
    case "early_exits":
      rows = [
        { label: "المدفوع", value: n(r["paid"]) },
        { label: "غرامة العميل", value: n(r["customer_fee"]) },
        { label: "يرجع للعميل", value: n(r["refund_amount"]), tone: "good" },
      ];
      break;
    case "checkin_ex":
      if (r["short"] == null) return null;
      rows = [{ label: "الناقص على العميل", value: n(r["short"]), tone: "bad" }];
      break;
    case "late_pay":
      rows = [
        { label: "فات ميعاده", value: n(r["late_amount"]), tone: "bad" },
        { label: "الباقي كله", value: n(r["left"]) },
      ];
      break;
    default:
      return null;
  }
  return { currency: cur, rows };
}
