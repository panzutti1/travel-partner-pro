// «كل العملاء والموردين» (owner 2026-12-02): both directories in one sheet. A party that is customer AND supplier is ONE
// row (owner's choice) with what he owes us, what we owe him and the net. Pure helpers: merge, filter, sort, cards.
import type { CustomerRow } from "@/features/customers/model";
import type { SupplierRow } from "@/features/suppliers/model";

export type Money = Record<string, number>;
export type Side = "customer" | "supplier" | "both";

export type PartnerRow = {
  id: string;
  code: string;
  name: string;
  side: Side;
  status: string;
  is_demo: boolean;
  phone: string | null;
  contact: string | null;
  cust?: CustomerRow;
  sup?: SupplierRow;
  bookings: number;
  live: number;
  last: string | null;
  /** he owes us (customer side) / we owe him (supplier side), per currency; null = no right to see it */
  owesUs: Money | null;
  weOwe: Money | null;
  /** owesUs − weOwe per currency (only when both are visible) */
  net: Money | null;
};

const add = (m: Money, cur: string, v: number) => {
  if (Math.abs(v) > 0.005) m[cur] = Math.round(((m[cur] ?? 0) + v) * 100) / 100;
};
const num = (m: Record<string, unknown> | null | undefined) =>
  Object.fromEntries(Object.entries(m ?? {}).map(([c, v]) => [c, Number(v)])) as Money;
export const moneyAny = (m: Money | null | undefined) =>
  Object.values(m ?? {}).some((v) => v > 0.005);

export function mergePartners(
  customers: readonly CustomerRow[] | null,
  suppliers: readonly SupplierRow[] | null,
): PartnerRow[] {
  const map = new Map<string, PartnerRow>();
  for (const c of customers ?? []) {
    map.set(c.id, {
      id: c.id,
      code: c.code,
      name: c.name,
      side: "customer",
      status: c.status,
      is_demo: c.is_demo,
      phone: c.contact?.phone || null,
      contact: c.contact?.name && c.contact.name !== c.name ? c.contact.name : null,
      cust: c,
      bookings: c.bookings,
      live: c.live,
      last: c.last_booked ? c.last_booked.slice(0, 10) : c.last_date,
      owesUs: num(c.owes),
      weOwe: null,
      net: null,
    });
  }
  for (const s of suppliers ?? []) {
    const had = map.get(s.id);
    const weOwe = s.owed == null ? null : num(s.owed);
    if (had) {
      had.side = "both";
      had.sup = s;
      had.bookings += s.bookings;
      had.live += s.live;
      if (s.last_date && (!had.last || s.last_date > had.last)) had.last = s.last_date;
      had.weOwe = weOwe;
      had.phone ??= s.contact?.phone || null;
    } else {
      map.set(s.id, {
        id: s.id,
        code: s.code,
        name: s.name,
        side: "supplier",
        status: s.status,
        is_demo: s.is_demo,
        phone: s.contact?.phone || null,
        contact: s.contact?.name && s.contact.name !== s.name ? s.contact.name : null,
        sup: s,
        bookings: s.bookings,
        live: s.live,
        last: s.last_date,
        owesUs: null,
        weOwe,
        net: null,
      });
    }
  }
  for (const r of map.values()) {
    if (r.side === "both" && r.owesUs && r.weOwe) {
      const n: Money = {};
      for (const [c, v] of Object.entries(r.owesUs)) add(n, c, v);
      for (const [c, v] of Object.entries(r.weOwe)) add(n, c, -v);
      r.net = n;
    }
  }
  return [...map.values()];
}

export type PartnerFilter =
  | "all"
  | "customers"
  | "suppliers"
  | "both"
  | "owesUs"
  | "weOwe"
  | "custBalance"
  | "ourBalance"
  | "late";

export const PARTNER_FILTERS: [PartnerFilter, string][] = [
  ["all", "الكل"],
  ["customers", "عملاء"],
  ["suppliers", "موردين"],
  ["both", "عميل ومورد"],
  ["owesUs", "عليه فلوس لينا"],
  ["weOwe", "لينا فلوس عليه"],
  ["custBalance", "ليه رصيد عندنا"],
  ["ourBalance", "رصيدنا عنده / تأمين"],
  ["late", "متأخرات"],
];

export type PartnerSort = "recent" | "bookings" | "owesUs" | "weOwe" | "name";
export const PARTNER_SORTS: [PartnerSort, string][] = [
  ["recent", "آخر تعامل"],
  ["bookings", "الأكثر حجوزات"],
  ["owesUs", "الأكبر عليه لينا"],
  ["weOwe", "الأكبر لينا عليه"],
  ["name", "الاسم"],
];

const total = (m: Money | null | undefined) => Object.values(m ?? {}).reduce((s, v) => s + v, 0);
const pools = (r: PartnerRow) => Object.values(r.sup?.ours ?? {});

export function matchesPartner(
  r: PartnerRow,
  f: PartnerFilter,
  lateSup: ReadonlySet<string>,
): boolean {
  switch (f) {
    case "all":
      return true;
    case "customers":
      return r.side !== "supplier";
    case "suppliers":
      return r.side !== "customer";
    case "both":
      return r.side === "both";
    case "owesUs":
      return moneyAny(r.owesUs);
    case "weOwe":
      return moneyAny(r.weOwe);
    case "custBalance":
      return Number(r.cust?.balance ?? 0) > 0.005;
    case "ourBalance":
      return pools(r).some((p) => Number(p.balance) > 0.005 || Number(p.insurance) > 0.005);
    case "late":
      return (r.cust?.late ?? 0) > 0 || lateSup.has(r.id);
  }
}

/**
 * Owner 2026-12-14: the sheet lists only partners with a live money position — he owes us, we owe him, he holds a
 * balance with us, or we hold a balance / insurance with him. All zero = hidden, even with past bookings.
 * A reader who may not see the money of a side the row has cannot be judged on it, so that row stays (never hide
 * what we cannot measure).
 */
export function hasPosition(r: PartnerRow): boolean {
  const cust = r.side !== "supplier";
  const supp = r.side !== "customer";
  const unknown = (cust && r.owesUs == null) || (supp && (r.weOwe == null || r.sup?.ours == null));
  if (unknown) return true;
  return (
    moneyAny(r.owesUs) ||
    moneyAny(r.weOwe) ||
    moneyAny(r.cust?.opening_owes) ||
    Number(r.cust?.balance ?? 0) > 0.005 ||
    pools(r).some((p) => Number(p.balance) > 0.005 || Number(p.insurance) > 0.005)
  );
}

/** Arabic letters folded so «احمد» finds «أحمد». */
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();

export function filterPartners(
  rows: readonly PartnerRow[],
  o: {
    q: string;
    filter: PartnerFilter;
    sort: PartnerSort;
    demo: boolean;
    lateSup: ReadonlySet<string>;
  },
): PartnerRow[] {
  const q = fold(o.q);
  const digits = o.q.replace(/\D/g, "");
  const out = rows.filter(
    (r) =>
      (o.demo || !r.is_demo) &&
      hasPosition(r) &&
      matchesPartner(r, o.filter, o.lateSup) &&
      (!q ||
        fold(`${r.name} ${r.code} ${r.contact ?? ""}`).includes(q) ||
        (digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits))),
  );
  const by: Record<PartnerSort, (a: PartnerRow, b: PartnerRow) => number> = {
    recent: (a, b) => (b.last ?? "").localeCompare(a.last ?? ""),
    bookings: (a, b) => b.bookings - a.bookings,
    owesUs: (a, b) => total(b.owesUs) - total(a.owesUs),
    weOwe: (a, b) => total(b.weOwe) - total(a.weOwe),
    name: (a, b) => a.name.localeCompare(b.name, "ar"),
  };
  return out.sort((a, b) => by[o.sort](a, b) || a.name.localeCompare(b.name, "ar"));
}

export function partnerCounts(
  rows: readonly PartnerRow[],
  demo: boolean,
  lateSup: ReadonlySet<string>,
) {
  const shown = rows.filter((r) => (demo || !r.is_demo) && hasPosition(r));
  return Object.fromEntries(
    PARTNER_FILTERS.map(([k]) => [k, shown.filter((r) => matchesPartner(r, k, lateSup)).length]),
  ) as Record<PartnerFilter, number>;
}

const DONE = new Set(["checked_in", "completed"]);

/** The cards over the rows shown. Each money total is null when the reader sees none of it. */
export function partnerTotals(
  rows: readonly PartnerRow[],
  payables: readonly {
    supplier_id: string;
    currency: string;
    remaining: number;
    due_date: string;
    stage?: string | null;
  }[],
  today: string,
) {
  const t = {
    sold: {} as Money,
    soldDone: {} as Money,
    soldLive: {} as Money,
    bought: {} as Money,
    boughtDone: {} as Money,
    boughtLive: {} as Money,
    owesUs: {} as Money,
    owesUsDone: {} as Money,
    owesUsLive: {} as Money,
    owesUsOpen: {} as Money,
    weOwe: {} as Money,
    weOweDone: {} as Money,
    weOweLive: {} as Money,
    weOweOpen: {} as Money,
    net: {} as Money,
    custBalance: {} as Money,
    ourBalance: {} as Money,
    insurance: {} as Money,
    supLate: {} as Money,
    supLateDone: {} as Money,
    supLateLive: {} as Money,
    custLate: 0,
    supLateCount: 0,
    bookings: 0,
    done: 0,
    live: 0,
    seeSold: false,
    seeBought: false,
    seeOwesUs: false,
    seeWeOwe: false,
    seePools: false,
    customers: 0,
    suppliers: 0,
    both: 0,
  };
  const ids = new Set<string>();
  let supBookings = 0;
  let supDone = 0;
  for (const r of rows) {
    ids.add(r.id);
    if (r.side === "both") t.both++;
    if (r.side !== "supplier") t.customers++;
    if (r.side !== "customer") t.suppliers++;
    const c = r.cust;
    if (c) {
      t.seeSold = true;
      t.seeOwesUs = true;
      for (const [k, v] of Object.entries(c.sold ?? {})) {
        add(t.sold, k, Number(v));
        add(t.soldLive, k, Number(v) - Number(c.sold_done?.[k] ?? 0));
      }
      for (const [k, v] of Object.entries(c.sold_done ?? {})) add(t.soldDone, k, Number(v));
      const open = c.opening_owes ?? {};
      const done = c.owes_done ?? {};
      for (const [k, v] of Object.entries(c.owes ?? {})) {
        add(t.owesUs, k, Number(v));
        add(t.owesUsLive, k, Math.max(Number(v) - Number(done[k] ?? 0) - Number(open[k] ?? 0), 0));
      }
      for (const [k, v] of Object.entries(done)) add(t.owesUsDone, k, Number(v));
      for (const [k, v] of Object.entries(open)) add(t.owesUsOpen, k, Number(v));
      if (Number(c.balance) > 0) add(t.custBalance, c.currency || "EGP", Number(c.balance));
      if (c.late > 0) t.custLate += c.late;
      t.bookings += c.bookings;
      t.done += c.done ?? 0;
    }
    const s = r.sup;
    if (s) {
      if (s.bought != null) t.seeBought = true;
      if (s.owed != null) t.seeWeOwe = true;
      if (s.ours != null) t.seePools = true;
      for (const [k, v] of Object.entries(s.bought ?? {})) {
        add(t.bought, k, Number(v));
        add(t.boughtLive, k, Number(v) - Number(s.bought_done?.[k] ?? 0));
      }
      for (const [k, v] of Object.entries(s.bought_done ?? {})) add(t.boughtDone, k, Number(v));
      for (const [k, v] of Object.entries(s.owed ?? {})) {
        add(t.weOwe, k, Number(v));
        add(
          t.weOweLive,
          k,
          Math.max(Number(v) - Number(s.owed_done?.[k] ?? 0) - Number(s.owed_open?.[k] ?? 0), 0),
        );
      }
      for (const [k, v] of Object.entries(s.owed_done ?? {})) add(t.weOweDone, k, Number(v));
      for (const [k, v] of Object.entries(s.owed_open ?? {})) add(t.weOweOpen, k, Number(v));
      for (const [k, p] of Object.entries(s.ours ?? {})) {
        add(t.ourBalance, k, Number(p.balance));
        add(t.insurance, k, Number(p.insurance));
      }
      // a booking has one customer and one (or more) suppliers: it is counted on the customer side only, so a
      // booking is not counted twice (owner 2026-12-08: 46 shown for 23); the supplier side counts only for a reader
      // who sees no customers
      supBookings += s.bookings;
      supDone += s.done ?? 0;
    }
  }
  for (const [k, v] of Object.entries(t.owesUs)) add(t.net, k, v);
  for (const [k, v] of Object.entries(t.weOwe)) add(t.net, k, -v);
  const late = new Set<string>();
  for (const p of payables) {
    if (!ids.has(p.supplier_id) || !(p.remaining > 0) || !(p.due_date < today)) continue;
    add(t.supLate, p.currency, p.remaining);
    add(DONE.has(p.stage ?? "") ? t.supLateDone : t.supLateLive, p.currency, p.remaining);
    late.add(p.supplier_id);
  }
  t.supLateCount = late.size;
  if (!t.seeSold) {
    t.bookings = supBookings;
    t.done = supDone;
  }
  t.live = Math.max(t.bookings - t.done, 0);
  // the owner's account of the whole book (2026-12-08): what everyone owes us vs what we owe everyone.
  //   ours   = customers' debts (bookings + openings) + our balance with suppliers + insurance with them
  //   theirs = customers' balance with us + what we owe suppliers after check-in + openings (the supplier page's
  //            rule; bookings not checked in yet are shown apart, not counted)
  //   net    = ours − theirs (+ = لينا)
  const ourAll: Money = {};
  for (const [k, v] of Object.entries(t.ourBalance)) add(ourAll, k, v);
  for (const [k, v] of Object.entries(t.insurance)) add(ourAll, k, v);
  const weOweNow: Money = {};
  for (const [k, v] of Object.entries(t.weOweDone)) add(weOweNow, k, v);
  for (const [k, v] of Object.entries(t.weOweOpen)) add(weOweNow, k, v);
  const netAll: Money = {};
  for (const [k, v] of Object.entries(t.owesUs)) add(netAll, k, v);
  for (const [k, v] of Object.entries(ourAll)) add(netAll, k, v);
  for (const [k, v] of Object.entries(t.custBalance)) add(netAll, k, -v);
  for (const [k, v] of Object.entries(weOweNow)) add(netAll, k, -v);
  return { ...t, ourAll, weOweNow, netAll };
}

export function lateSupplierIds(
  payables: readonly { supplier_id: string; remaining: number; due_date: string }[],
  today: string,
) {
  return new Set(
    payables.filter((p) => p.remaining > 0 && p.due_date < today).map((p) => p.supplier_id),
  );
}
