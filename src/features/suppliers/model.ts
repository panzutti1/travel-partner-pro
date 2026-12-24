// «الموردين»: types and pure helpers for the list (tags, filters, sorting) and the profile.
import { fold } from "@/features/new-booking/hotel-search";
import type { SupRule } from "@/features/payments/api";
import type { GroupSupplierSettlement } from "./api";

export type Money = Record<string, number>;
export type SupplierHotel = {
  id: string;
  code?: string;
  name: string;
  city: string | null;
  stars: number | null;
  contract_mode: string;
  cover_path: string | null;
  role: "owner" | "agent";
  status?: string;
  phone?: string;
  agent?: string | null;
};
export type SupplierRow = {
  id: string;
  code: string;
  name: string;
  category: string | null;
  types: string[];
  is_customer: boolean;
  is_individual: boolean;
  status: string;
  is_demo: boolean;
  contact: { name: string; phone: string } | null;
  hotels: SupplierHotel[];
  services: string[];
  offers: number;
  deal_mode?: "contracted" | "external" | null;
  contracted: boolean;
  bookings: number;
  live: number;
  last_date: string | null;
  /** what we still owe per currency (null = no right to see costs) */
  owed: Money | null;
  /** our balance / insurance with him per currency (payables readers only) */
  ours?: Record<string, { balance: number; insurance: number }> | null;
  /** bookings carried out (checked in / completed) */
  done?: number;
  /** what we bought from him per currency (cost viewers only); `bought_done` = carried out */
  bought?: Money | null;
  bought_done?: Money | null;
  /** what we owe on bookings carried out / from opening balances (payables readers only) */
  owed_done?: Money | null;
  owed_open?: Money | null;
};

export type SupplierBooking = {
  reservation_id: string;
  ref: string;
  kind: string;
  title: string | null;
  customer: string | null;
  guest: string;
  start: string | null;
  end: string | null;
  stage: string;
  cancelled: boolean;
  currency: string;
  sell: number;
  cost: number | null;
  /** paid to him on the whole reservation (shown once per reservation) */
  paid: number | null;
  /** how many service lines of this reservation are his (Phase 1 C1) */
  lines?: number;
  cancel_state?: string | null;
  /** the customer pays him directly — planned, recorded at check-in (owner 2026-11-22) */
  at_supplier?: number;
  /** above what we still owe him on it = ours with him */
  at_supplier_extra?: number;
  /** recorded at check-in above his cost (went off his other bookings or stays our balance) */
  collected_extra?: number;
  /** the commercial booking this period belongs to (booking group; a lone booking = its own id) */
  group_id?: string;
  /** how many periods of that booking are his */
  group_periods?: number;
  /** checked in / done, or a room marked «سكن» — only then it counts in «مستحق علينا» (owner 2026-12-07) */
  checked_in?: boolean;
  /** recorded as collected by this supplier from the customer (owner 2026-12-07) */
  collected_at_supplier?: number;
  /** what the customer paid us on it (receipts, not the internal netting) */
  paid_us?: number;
};

/** What customers pay him directly, per currency: planned (and its part above his cost) + recorded extra. */
export type CollectDirect = {
  currency: string;
  planned: number;
  planned_extra: number;
  recorded_extra: number;
  bookings: number;
};

/**
 * What we owe him on ONE commercial booking. `reservation_id` / `ref` = the period a new request is
 * attached to (the server checks it against the whole booking). `remaining` = THE one number (owner
 * 2026-11-24): what the customer pays the hotel directly as agreed is not ours from day one.
 */
export type SupplierPayable = {
  reservation_id: string;
  ref: string;
  title: string | null;
  customer: string | null;
  start: string | null;
  currency: string;
  cost: number | null;
  paid: number;
  requested: number;
  remaining: number;
  due_date: string | null;
  group_id?: string;
  status?: "ok" | "incomplete_cost" | "mixed_customers" | "no_supplier_services";
  periods?: number;
  refs?: string[];
  request_room?: number | null;
  supplier_remaining_confirmed?: number | null;
  direct_collection_planned?: number;
  direct_collected_confirmed?: number;
  hotel_name?: string | null;
  missing_cost_lines?: number;
};

export type SupplierPenalty = {
  reservation_id: string;
  ref: string;
  currency: string;
  title: string | null;
  /** approved | adjusted | waived | pending | legacy */
  state: string;
  registered: number;
  final: number | null;
  paid: number;
  owed: number;
  cancelled_at: string | null;
  decided_at: string | null;
};

export const PENALTY_STATE: Record<string, string> = {
  approved: "معتمدة",
  adjusted: "اتعدلت واتعتمدت",
  waived: "اتلغت (من غير غرامة)",
  pending: "مستنية اعتماد الحسابات",
  legacy: "إلغاء قديم — محتاج مراجعة",
};

export type SupplierProfile = {
  collect_direct?: CollectDirect[];
  can: {
    money: boolean;
    balances: boolean;
    accounts: boolean;
    edit: boolean;
    hotels: boolean;
    statements?: boolean;
    /** record supplier money: deduct insurance / take it back (finance, GM) */
    pay?: boolean;
    /** upload supplier papers */
    docs?: boolean;
  };
  party: {
    id: string;
    code: string;
    name: string;
    legal_name: string;
    category: string | null;
    types: string[];
    is_supplier: boolean;
    is_customer: boolean;
    is_individual: boolean;
    status: string;
    is_demo: boolean;
    tax_id: string;
    commercial_registration: string;
    address: string;
    notes: string;
    default_currency: string | null;
    payment_mode: string;
    deal_mode?: "contracted" | "external" | null;
    confirm_via?: string;
    confirm_hours?: number | null;
    credit_limit: number | null;
    payment_due_days: number | null;
    created_at: string;
    updated_at: string;
    created_by: string | null;
  };
  contacts: {
    name: string;
    department: string;
    phone: string;
    email: string;
    is_primary: boolean;
    notes: string;
  }[];
  payout_accounts: {
    kind: string;
    label: string;
    holder: string | null;
    bank: string | null;
    branch: string | null;
    currency: string;
    is_default: boolean;
    account: string | null;
    iban: string | null;
    swift: string | null;
  }[];
  hotels: SupplierHotel[];
  services: {
    id?: string;
    kind: string;
    title: string;
    countries: string[] | null;
    from: string;
    to: string;
    notes: string;
    stops: unknown[];
    schedules: unknown[];
  }[];
  offers: {
    id: string;
    kind: string;
    title: string;
    currency: string;
    pricing: string;
    sell: number;
    from: string | null;
    to: string | null;
    active: boolean;
    cost: number | null;
  }[];
  terms: {
    hotel_pay: string;
    hotel_max_pct: number | null;
    min_prepay_pct: number | null;
    schedule: SupRule[];
    notes: string;
    arrival_account: string | null;
  } | null;
  requirements: { kind: string; label: string; per: string; required: boolean }[];
  stats: {
    total: number;
    cancelled: number;
    live: number;
    in_house: number;
    upcoming: number;
    first: string | null;
    last: string | null;
    nights: number;
    by_kind: Record<string, number>;
    by_year: { year: number; bookings: number }[];
    money: {
      currency: string;
      sell: number;
      cost: number | null;
      profit: number | null;
      profit_realized?: number | null;
      profit_expected?: number | null;
      /** approved cancellation fees we owe him (cost side) */
      penalties?: number | null;
      /** registered, not approved yet — not payable */
      penalties_unapproved?: number | null;
    }[];
    bookings_total?: number;
    /** commercial bookings (booking groups) — `periods` = the reservations behind them */
    commercial?: { total: number; cancelled: number; periods: number; multi: number };
  };
  /** one row per reservation (Phase 1 C1): the payment is recorded per reservation, so it is shown once */
  bookings: SupplierBooking[];
  bookings_total?: number;
  /** cancelled bookings with a fee towards him (cost viewers only) */
  penalties?: SupplierPenalty[] | null;
  balances: {
    customer: {
      currency: string;
      charged: number;
      received: number;
      remaining: number;
      net_balance: number;
      /** he will pay the hotel / supplier directly (planned): not owed to us */
      at_supplier?: number;
    }[];
    supplier: {
      currency: string;
      owed: number;
      paid: number;
      remaining: number;
      net_balance: number;
      /** the hotel / supplier collects this from the customer directly (planned): not ours to pay */
      at_supplier?: number;
    }[];
  } | null;
  /** one entry per commercial booking × currency (owner 2026-11-24; server: supplier_group_payables_core) */
  payables: SupplierPayable[] | null;
  /** our opening balance / additions to him still owed (owner 2026-11-29) */
  opening?: { currency: string; total: number; owed: number }[] | null;
  /** insurance / advance with the supplier per currency, and what he got above the cost of bookings */
  insurance: { currency: string; balance: number; overpaid: number }[] | null;
  /** our money with him per currency, in two pools: balance (to spend) and insurance (guarantee) */
  pools?: { currency: string; balance: number; insurance: number }[] | null;
  requests:
    | {
        id: string;
        ref: string;
        purpose: string;
        amount: number;
        currency: string;
        status: string;
        created_at: string;
        booking: string | null;
      }[]
    | null;
  insurance_log:
    | {
        kind: "paid" | "used" | "back" | "moved";
        pool?: "balance" | "insurance" | null;
        at: string;
        date: string;
        ref: string;
        amount: number;
        currency: string;
        note: string;
        account?: string;
        by: string | null;
      }[]
    | null;
  bills:
    | {
        ref: string;
        invoice_no: string;
        date: string;
        currency: string;
        total: number;
        status: string;
      }[]
    | null;
};

/** What a supplier gives us, in the owner's words. */
export const KIND_LABEL: Record<string, string> = {
  hotel: "فنادق",
  agency: "وسيط فنادق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرات",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلات اليوم",
  other: "خدمات أخرى",
};
export const SERVICE_KINDS = ["transport", "flight", "visa", "umrah", "hajj", "daytrip", "other"];

export type SupplierTag = "hotel_contracted" | "hotel_outside" | "agency" | "service" | "both";
export const TAG_LABEL: Record<SupplierTag, string> = {
  hotel_contracted: "فندق متعاقد",
  hotel_outside: "فندق خارجي",
  agency: "وسيط فنادق",
  service: "شركة خدمات",
  both: "مورد وعميل",
};

/** How we deal with the supplier: a contracted hotel / an outside one / an intermediary / services. */
export function supplierTags(
  r: Pick<SupplierRow, "types" | "hotels" | "services" | "is_customer">,
) {
  const tags: SupplierTag[] = [];
  const own = r.hotels.filter((h) => h.role === "owner");
  if (own.some((h) => h.contract_mode === "contracted")) tags.push("hotel_contracted");
  else if (r.types.includes("hotel") || own.length > 0) tags.push("hotel_outside");
  if (r.types.includes("agency") || r.hotels.some((h) => h.role === "agent")) tags.push("agency");
  if (r.services.length > 0 || r.types.some((t) => SERVICE_KINDS.includes(t))) tags.push("service");
  if (r.is_customer) tags.push("both");
  return tags;
}

// The chips follow «كل العملاء» (owner 2026-12-01: «نفس فكرة فلتر العملاء بس فِت على الموردين»): kind of supplier,
// how we deal with him, the money both ways, then bookings. «دفعات متأخرة» needs the payables (finance only).
export type DirFilter =
  | "all"
  | "hotels"
  | "agency"
  | "service"
  | "contracted"
  | "outside"
  | "owed"
  | "late"
  | "balance"
  | "insurance"
  | "both"
  | "none";
export const DIR_FILTERS: [DirFilter, string][] = [
  ["all", "الكل"],
  ["hotels", "فنادق"],
  ["agency", "وسطاء"],
  ["service", "شركات خدمات"],
  ["contracted", "متعاقد معاه"],
  ["outside", "خارجي"],
  ["owed", "علينا فلوس ليه"],
  ["late", "دفعات متأخرة"],
  ["balance", "لينا رصيد عنده"],
  ["insurance", "لينا تأمين عنده"],
  ["both", "مورد وعميل"],
  ["none", "من غير حجوزات"],
];
export type DirSort = "name" | "bookings" | "recent" | "owed";

const poolSum = (r: SupplierRow, k: "balance" | "insurance") =>
  Object.values(r.ours ?? {}).reduce((s, v) => s + Number(v?.[k] ?? 0), 0);

/** `late` = suppliers with money past its pay date (from the payables; empty when not loaded). */
export function matchesFilter(r: SupplierRow, f: DirFilter, late: ReadonlySet<string> = new Set()) {
  const t = supplierTags(r);
  switch (f) {
    case "all":
      return true;
    case "contracted":
      return r.contracted;
    case "outside":
      return !r.contracted;
    case "hotels":
      return t.includes("hotel_contracted") || t.includes("hotel_outside");
    case "agency":
      return t.includes("agency");
    case "service":
      return t.includes("service");
    case "owed":
      return owedTotal(r) > 0;
    case "late":
      return late.has(r.id);
    case "balance":
      return poolSum(r, "balance") > 0;
    case "insurance":
      return poolSum(r, "insurance") > 0;
    case "both":
      return r.is_customer;
    case "none":
      return r.bookings === 0;
  }
}

/** Suppliers with a payment past its due date (`due_date` before today, something still to pay). */
export function lateSuppliers(
  payables: readonly { supplier_id: string; due_date: string; remaining: number }[],
  today: string,
) {
  return new Set(
    payables.filter((p) => p.remaining > 0 && p.due_date < today).map((p) => p.supplier_id),
  );
}

/** Sum of what we owe in every currency (for sorting only). */
export const owedTotal = (r: SupplierRow) =>
  Object.values(r.owed ?? {}).reduce((s, v) => s + Number(v), 0);

export function filterSuppliers(
  rows: readonly SupplierRow[],
  opt: { q: string; filter: DirFilter; sort: DirSort; demo: boolean; late?: ReadonlySet<string> },
) {
  const words = fold(opt.q).split(" ").filter(Boolean);
  const out = rows.filter((r) => {
    if (!opt.demo && r.is_demo) return false;
    if (!matchesFilter(r, opt.filter, opt.late)) return false;
    if (words.length === 0) return true;
    const hay = fold(
      [
        r.name,
        r.code,
        r.category ?? "",
        r.contact?.name ?? "",
        r.contact?.phone ?? "",
        ...r.hotels.map((h) => `${h.name} ${h.city ?? ""}`),
        ...r.services.map((k) => KIND_LABEL[k] ?? k),
        ...supplierTags(r).map((t) => TAG_LABEL[t]),
      ].join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
  const by: Record<DirSort, (a: SupplierRow, b: SupplierRow) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, "ar"),
    bookings: (a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name, "ar"),
    recent: (a, b) => (b.last_date ?? "").localeCompare(a.last_date ?? ""),
    owed: (a, b) => owedTotal(b) - owedTotal(a),
  };
  return [...out].sort(by[opt.sort]);
}

/** Counts per filter chip (demo rows follow the switch). */
export function filterCounts(
  rows: readonly SupplierRow[],
  demo: boolean,
  late?: ReadonlySet<string>,
) {
  const shown = rows.filter((r) => demo || !r.is_demo);
  return Object.fromEntries(
    DIR_FILTERS.map(([k]) => [k, shown.filter((r) => matchesFilter(r, k, late)).length]),
  ) as Record<DirFilter, number>;
}

/** Bookings tab filter. */
export type BookFilter = "all" | "live" | "upcoming" | "done" | "cancelled";
export function filterBookings(list: readonly SupplierBooking[], f: BookFilter, today: string) {
  return list.filter((b) => {
    if (f === "all") return true;
    if (f === "cancelled") return b.cancelled;
    if (b.cancelled) return false;
    if (f === "live") return ["awaiting", "hotel_confirmation", "confirmed"].includes(b.stage);
    if (f === "upcoming") return (b.start ?? "") >= today;
    return b.stage === "checked_in" || (b.end ?? b.start ?? "") < today;
  });
}

export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("");

/** «مستحق علينا» per currency: what is left to pay on the bookings sent to the supplier. */
export function owedByUs(p: Pick<SupplierProfile, "payables">) {
  const m: Record<string, number> = {};
  for (const x of p.payables ?? []) m[x.currency] = (m[x.currency] ?? 0) + Number(x.remaining);
  return m;
}

/**
 * What we really pay him now: «الرصيد المستحق» minus what the supplier collects from customers above his cost
 * (planned, not yet booked off at check-in), per currency. Only currencies where that difference exists.
 */
export function netAfterDirect(
  owed: Record<string, number>,
  direct: readonly Pick<CollectDirect, "currency" | "planned_extra">[] | undefined,
) {
  const out: Record<string, number> = {};
  for (const c of direct ?? []) {
    const extra = Number(c.planned_extra);
    if (!(extra > 0)) continue;
    out[c.currency] = Math.max(0, Math.round(((owed[c.currency] ?? 0) - extra) * 100) / 100);
  }
  return out;
}

/** Our money held by the supplier, per currency: «رصيد» (spent on bookings) and «تأمين» (guarantee). */
export function poolTotals(p: { pools?: SupplierProfile["pools"] }) {
  const balance: Record<string, number> = {};
  const insurance: Record<string, number> = {};
  for (const x of p.pools ?? []) {
    if (Number(x.balance) > 0) balance[x.currency] = Number(x.balance);
    if (Number(x.insurance) > 0) insurance[x.currency] = Number(x.insurance);
  }
  return { balance, insurance };
}

/**
 * «مستحق دفع لينا» per currency: our balance with the supplier (not the insurance), what he got
 * above the bookings' cost, and — when he is a customer too — what he still owes us.
 */
/**
 * The three things the old «مستحق دفع لينا» added up, kept apart (audit B3, 2026-11-22): our free balance with
 * him, what we paid above a booking's cost, and what he owes us as a customer after his own balance with us.
 * Insurance is never here (restricted, its own tile).
 */
export function owedToUsParts(
  p: Pick<SupplierProfile, "insurance" | "balances"> & { pools?: SupplierProfile["pools"] },
) {
  const pick = (rows: readonly { currency: string; v: number }[]) => {
    const m: Record<string, number> = {};
    for (const r of rows)
      if (r.v > 0.005) m[r.currency] = Math.round(((m[r.currency] ?? 0) + r.v) * 100) / 100;
    return m;
  };
  return {
    balance: pick((p.pools ?? []).map((x) => ({ currency: x.currency, v: Number(x.balance) }))),
    overpaid: pick(
      (p.insurance ?? []).map((x) => ({ currency: x.currency, v: Number(x.overpaid) })),
    ),
    asCustomer: pick(
      (p.balances?.customer ?? []).map((x) => ({ currency: x.currency, v: Number(x.net_balance) })),
    ),
  };
}

/** @deprecated mixes three meanings (audit B3) — use `owedToUsParts` */
export function owedToUs(
  p: Pick<SupplierProfile, "insurance" | "balances"> & { pools?: SupplierProfile["pools"] },
) {
  const m: Record<string, number> = {};
  const add = (c: string, v: number) => {
    if (v > 0) m[c] = Math.round(((m[c] ?? 0) + v) * 100) / 100;
  };
  // Insurance is a guarantee held by the supplier, not money due back (owner 2026-11-22): it has
  // its own tile «تأميننا عنده» and never counts here.
  for (const i of p.insurance ?? []) add(i.currency, Number(i.overpaid));
  for (const x of p.pools ?? []) add(x.currency, Number(x.balance));
  for (const c of p.balances?.customer ?? []) add(c.currency, Number(c.remaining));
  return m;
}

// ------------------------------------------------------------------ commercial bookings (owner 2026-11-24)
const STAGE_RANK: Record<string, number> = {
  awaiting: 0,
  hotel_confirmation: 1,
  confirmed: 2,
  checked_in: 3,
};

/** One commercial booking with this supplier: its periods, and totals per currency. */
export type CommercialBooking = {
  key: string;
  group_id: string;
  periods: SupplierBooking[];
  first: SupplierBooking;
  currency: string;
  start: string | null;
  end: string | null;
  sell: number;
  /** null when any period has no cost yet (or the viewer can't see costs) */
  cost: number | null;
  paid: number | null;
  /** the least advanced live period's stage; «cancelled» only when every period is */
  stage: string;
  cancelled: boolean;
};

/**
 * Periods → commercial bookings (booking group × currency), keeping the list's order (the first
 * period seen places the booking). Counting, money and status are per booking; periods stay inside.
 */
export function commercialBookings(list: readonly SupplierBooking[]): CommercialBooking[] {
  const m = new Map<string, CommercialBooking>();
  for (const b of list) {
    const gid = b.group_id ?? b.reservation_id;
    const key = `${gid}:${b.currency}`;
    let g = m.get(key);
    if (!g) {
      g = {
        key,
        group_id: gid,
        periods: [],
        first: b,
        currency: b.currency,
        start: b.start,
        end: b.end,
        sell: 0,
        cost: 0,
        paid: 0,
        stage: b.stage,
        cancelled: true,
      };
      m.set(key, g);
    }
    g.periods.push(b);
    g.sell += Number(b.sell ?? 0);
    g.cost = g.cost === null || b.cost === null ? null : g.cost + Number(b.cost);
    g.paid = g.paid === null || b.paid === null ? null : g.paid + Number(b.paid);
    if (b.start && (!g.start || b.start < g.start)) g.start = b.start;
    const e = b.end ?? b.start;
    if (e && (!g.end || e > g.end)) g.end = e;
  }
  for (const g of m.values()) {
    g.periods.sort(
      (a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.ref.localeCompare(b.ref),
    );
    g.first = g.periods[0]!;
    const live = g.periods.filter((p) => !p.cancelled);
    g.cancelled = live.length === 0;
    g.stage = g.cancelled
      ? "cancelled"
      : live.reduce(
          (s, p) => ((STAGE_RANK[p.stage] ?? 9) < (STAGE_RANK[s] ?? 9) ? p.stage : s),
          live[0]!.stage,
        );
  }
  return [...m.values()];
}

const DONE_STAGES = new Set(["checked_in", "completed"]);

/** The cards on top of «كل الموردين» (owner 2026-12-02) over the suppliers shown (chip, search, demo). `late` = the
 *  payables past their due date; money totals stay null when the reader can't see them. */
export function supTotals(
  rows: readonly SupplierRow[],
  late: readonly {
    supplier_id: string;
    currency: string;
    remaining: number;
    due_date: string;
    stage?: string | null;
  }[],
  today: string,
) {
  const add = (m: Record<string, number>, cur: string, v: number) => {
    if (Math.abs(v) > 0.005) m[cur] = Math.round(((m[cur] ?? 0) + v) * 100) / 100;
  };
  const ids = new Set(rows.map((r) => r.id));
  const t = {
    money: rows.some((r) => r.bought != null),
    payables: rows.some((r) => r.owed != null),
    pools: rows.some((r) => r.ours != null),
    bought: {} as Record<string, number>,
    boughtDone: {} as Record<string, number>,
    boughtExpected: {} as Record<string, number>,
    owed: {} as Record<string, number>,
    balance: {} as Record<string, number>,
    insurance: {} as Record<string, number>,
    owedDone: {} as Record<string, number>,
    owedOpen: {} as Record<string, number>,
    owedLive: {} as Record<string, number>,
    late: {} as Record<string, number>,
    lateDone: {} as Record<string, number>,
    lateLive: {} as Record<string, number>,
    owing: 0,
    withBalance: 0,
    withInsurance: 0,
    lateSuppliers: 0,
    bookings: 0,
    done: 0,
    live: 0,
  };
  for (const r of rows) {
    for (const [c, v] of Object.entries(r.bought ?? {})) {
      add(t.bought, c, Number(v));
      add(t.boughtExpected, c, Number(v) - Number(r.bought_done?.[c] ?? 0));
    }
    for (const [c, v] of Object.entries(r.bought_done ?? {})) add(t.boughtDone, c, Number(v));
    let owes = false;
    for (const [c, v] of Object.entries(r.owed ?? {})) {
      add(t.owed, c, Number(v));
      if (Number(v) > 0.005) owes = true;
    }
    if (owes) t.owing++;
    for (const [c, v] of Object.entries(r.owed_done ?? {})) add(t.owedDone, c, Number(v));
    for (const [c, v] of Object.entries(r.owed_open ?? {})) add(t.owedOpen, c, Number(v));
    for (const [c, v] of Object.entries(r.owed ?? {}))
      add(
        t.owedLive,
        c,
        Math.max(Number(v) - Number(r.owed_done?.[c] ?? 0) - Number(r.owed_open?.[c] ?? 0), 0),
      );
    let bal = false;
    let ins = false;
    for (const [c, p] of Object.entries(r.ours ?? {})) {
      add(t.balance, c, Number(p.balance));
      add(t.insurance, c, Number(p.insurance));
      if (Number(p.balance) > 0.005) bal = true;
      if (Number(p.insurance) > 0.005) ins = true;
    }
    if (bal) t.withBalance++;
    if (ins) t.withInsurance++;
    t.bookings += r.bookings;
    t.done += r.done ?? 0;
  }
  const lateIds = new Set<string>();
  for (const p of late) {
    if (!ids.has(p.supplier_id) || !(p.remaining > 0) || !(p.due_date < today)) continue;
    add(t.late, p.currency, p.remaining);
    add(DONE_STAGES.has(p.stage ?? "") ? t.lateDone : t.lateLive, p.currency, p.remaining);
    lateIds.add(p.supplier_id);
  }
  t.lateSuppliers = lateIds.size;
  t.live = Math.max(t.bookings - t.done, 0);
  return t;
}

/**
 * «مستحق علينا» for a supplier (owner 2026-12-07): every payment to him (transfers, what customers paid him directly,
 * our balance with him) comes off the total at once, and a booking counts only after check-in. `net` is the server's
 * total per currency (all bookings' remaining + opening balance − our free balance); the bookings not checked in yet
 * are taken out of it whole (their cost, less what the customer pays him directly) and shown apart.
 */
/**
 * Where we stand with a supplier, exactly as the dashboard's four cards show it (owner 2026-12-07) — one place
 * for the page and the supplier statement PDF (owner 2026-12-07: «زي صفحة المورد في السيستم»): the server's
 * booking-group settlements (payable − our credit; a currency with an incomplete cost is left out) + what we still
 * owe him of his opening / additions, then `owedAfterCheckIn`. `insurance` = the insurance pool.
 * Our free balance with him («رصيد», not the insurance) is money he owes us (owner 2026-12-24: «رصيد عند المورد …
 * مش بيظهر في الصافي»): it joins `after.ahead` and the net. `advance` = only what we paid on bookings not started yet.
 */
export function supplierStanding(
  p: Pick<SupplierProfile, "bookings"> & {
    opening?: SupplierProfile["opening"];
    pools?: SupplierProfile["pools"];
  },
  grouped: readonly GroupSupplierSettlement[],
) {
  const owed: Record<string, number> = {};
  const incomplete = new Set<string>();
  for (const x of grouped) {
    const payable = x.supplier_payable ?? x.supplier_remaining_expected;
    if (x.status !== "ok" || payable === null || payable === undefined) {
      incomplete.add(x.currency);
      continue;
    }
    owed[x.currency] =
      (owed[x.currency] ?? 0) +
      Number(payable) -
      Number(x.our_credit ?? x.our_credit_confirmed ?? 0);
  }
  for (const cur of incomplete) delete owed[cur];
  for (const o of p.opening ?? [])
    if (!incomplete.has(o.currency)) owed[o.currency] = (owed[o.currency] ?? 0) + Number(o.owed);
  const booked = owedAfterCheckIn(owed, p.bookings);
  const pools = poolTotals(p);
  const advance = booked.ahead;
  const ahead: Record<string, number> = { ...advance };
  /** everything, the coming bookings included, signed like `net`: minus = we owe him */
  const total: Record<string, number> = {};
  for (const [c, v] of Object.entries(owed)) total[c] = Math.round(-v * 100) / 100;
  for (const [c, v] of Object.entries(pools.balance)) {
    if (incomplete.has(c)) continue;
    ahead[c] = Math.round(((ahead[c] ?? 0) + v) * 100) / 100;
    total[c] = Math.round(((total[c] ?? 0) + v) * 100) / 100;
  }
  const after = { ...booked, ahead };
  /** «إجمالي الرصيد» signed: minus = we owe him */
  const net: Record<string, number> = {};
  for (const c of new Set([...Object.keys(after.now), ...Object.keys(after.ahead)]))
    net[c] = Math.round(((after.ahead[c] ?? 0) - (after.now[c] ?? 0)) * 100) / 100;
  return { owed, incomplete, after, advance, total, net, insurance: pools.insurance };
}

export function owedAfterCheckIn(
  net: Record<string, number>,
  bookings: readonly Pick<
    SupplierBooking,
    "reservation_id" | "ref" | "currency" | "cost" | "cancelled" | "checked_in" | "at_supplier"
  >[],
) {
  const future: Record<string, number> = {};
  const refs: string[] = [];
  const seen = new Set<string>();
  for (const b of bookings) {
    if (b.cancelled || b.checked_in !== false) continue;
    const v = Math.max(0, Number(b.cost ?? 0) - Number(b.at_supplier ?? 0));
    future[b.currency] = Math.round(((future[b.currency] ?? 0) + v) * 100) / 100;
    if (!seen.has(b.reservation_id)) {
      seen.add(b.reservation_id);
      refs.push(b.ref);
    }
  }
  const now: Record<string, number> = {};
  const ahead: Record<string, number> = {};
  for (const cur of new Set([...Object.keys(net), ...Object.keys(future)])) {
    if (!(cur in net)) continue;
    const v = Math.round(((net[cur] ?? 0) - (future[cur] ?? 0)) * 100) / 100;
    if (v >= 0) now[cur] = v;
    else ahead[cur] = -v;
  }
  return { now, future, ahead, refs };
}
