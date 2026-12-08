// «العملاء» (owner 2026-11-18): the customers sheet and the customer page. Pure helpers (tested).
import { fold } from "@/features/new-booking/hotel-search";
import { DOC_KINDS } from "@/features/finance/model";
import { EVENT_TEXT } from "@/features/hotel-bookings/model";

export type Money = Record<string, number>;

/** «شركة» / «هيئة» / «فرد» (owner 2026-11-19) */
export type CustKind = "company" | "authority" | "individual";
export const CUST_KIND_LABEL: Record<CustKind, string> = {
  company: "شركة",
  authority: "هيئة",
  individual: "فرد",
};
/** A company's type under «شركة» (owner 2026-11-28, decision P4). */
export type CompanyType = "travel_agency" | "staff_travel";
export const COMPANY_TYPE_TEXT: Record<CompanyType, string> = {
  travel_agency: "شركة سياحة",
  staff_travel: "شركة لموظفيها",
};
/** «شركة · شركة سياحة», «شركة · لسه ماتحددش نوعها», «هيئة», «فرد». */
export const kindText = (r: {
  is_individual: boolean;
  kind?: string | null;
  company_type?: string | null;
}): string => {
  const k = custKind(r);
  if (k !== "company") return CUST_KIND_LABEL[k];
  const t = r.company_type as CompanyType | null | undefined;
  return t && t in COMPANY_TYPE_TEXT
    ? `${CUST_KIND_LABEL.company} · ${COMPANY_TYPE_TEXT[t]}`
    : `${CUST_KIND_LABEL.company} · لسه ماتحددش نوعها`;
};
/** The kind of a customer (older rows: individual or company). */
export const custKind = (r: { is_individual: boolean; kind?: string | null }): CustKind =>
  r.is_individual
    ? "individual"
    : r.kind === "authority" || r.kind === "company"
      ? r.kind
      : "company";

export type CustomerRow = {
  id: string;
  code: string;
  name: string;
  is_individual: boolean;
  kind?: CustKind;
  company_type?: CompanyType | null;
  is_supplier: boolean;
  status: string;
  is_demo: boolean;
  category: string | null;
  contact: { name: string; phone: string } | null;
  payment_mode: "cash" | "credit" | string;
  credit_limit: number;
  currency: string;
  bookings: number;
  live: number;
  last_date: string | null;
  last_booked: string | null;
  sold: Money;
  owes: Money;
  balance: number;
  late: number;
  /** sales of bookings already carried out (checked in / completed); `sold − sold_done` = still expected */
  sold_done?: Money;
  /** bookings carried out (not cancelled) */
  done?: number;
  /** cancelled bookings */
  cancelled?: number;
  /** what is still owed from opening balances / additions; on bookings carried out */
  opening_owes?: Money;
  owes_done?: Money;
};

export type CustomerBooking = {
  reservation_id: string;
  ref: string;
  group_id: string | null;
  kind: string;
  title: string | null;
  guest: string | null;
  start: string | null;
  end: string | null;
  stage: string;
  cancelled: boolean;
  currency: string;
  due: number;
  /** confirmed money only (Phase 1, 2026-11-22); transfers waiting for finance are in `pending` */
  paid: number;
  /** confirmed outstanding: what is still owed after confirmed money (0 for an unapproved cancellation fee) */
  owes: number;
  pending?: number;
  /** provisional: owes − pending transfers, never below 0 */
  expected?: number;
  /** approved | pending | legacy when cancelled */
  cancel_state?: string | null;
  /** a cancellation fee registered but not approved yet (not owed yet) */
  fee_unapproved?: number;
  due_date: string | null;
  pay_way: string;
  created_at: string;
  by: string | null;
  owner: string | null;
  /** sell − cost of its live lines / of the lines whose service started (`supplier_costs.view` only; migration
   *  20261208050000) — for the «من / إلى» filter */
  profit?: number | null;
  profit_realized?: number | null;
};

export type CustomerActivity = {
  at: string;
  type: "event" | "money" | "note" | "request" | "web";
  event?: string;
  kind?: string;
  status?: string;
  reason?: string | null;
  ref?: string;
  reservation_id?: string;
  amount?: number | null;
  currency?: string | null;
  date?: string | null;
  by?: string | null;
};

export type CustomerPayment = {
  id: string;
  ref: string;
  kind: string;
  status: string;
  date: string;
  at: string;
  amount: number;
  currency: string;
  transfer_ref: string;
  method: string | null;
  account: string | null;
  check: string | null;
  refs: string[];
  notes: string;
  by: string | null;
};

export type CustomerProfile = {
  can: {
    money: boolean;
    balances: boolean;
    statements: boolean;
    book: boolean;
    deposit: boolean;
    credit: boolean;
    netting: boolean;
    collect: boolean;
    edit: boolean;
    docs: boolean;
    supplier_page: boolean;
  };
  party: {
    id: string;
    code: string;
    name: string;
    legal_name: string;
    category: string | null;
    is_individual: boolean;
    kind?: CustKind;
    company_type?: CompanyType | null;
    is_supplier: boolean;
    status: string;
    is_demo: boolean;
    tax_id: string;
    commercial_registration: string;
    address: string;
    notes: string;
    default_currency: string;
    payment_mode: string;
    credit_limit: number;
    payment_terms_days: number | null;
    created_at: string;
    created_by: string | null;
  };
  contacts: {
    id: string;
    name: string;
    department: string;
    phone: string;
    email: string;
    is_primary: boolean;
    notes: string;
  }[];
  /** his opening balance / additions still owed (owner 2026-11-29) */
  opening?: { currency: string; total: number; owed: number }[];
  credit: {
    mode: string;
    currency: string;
    limit: number;
    balance: number;
    pending_deposits: number;
    used: number;
    headroom: number;
  } | null;
  balances: { currency: string; balance: number }[];
  stats: {
    total: number;
    cancelled: number;
    live: number;
    in_house: number;
    upcoming: number;
    trips: number;
    first: string | null;
    last: string | null;
    first_booked: string | null;
    by_kind: Record<string, number>;
    by_year: { year: number; bookings: number }[];
    top_hotels: { id: string; name: string; bookings: number }[];
    money: {
      currency: string;
      /** booking sales: live bookings only (cancellation fees apart) */
      sold: number | null;
      /** confirmed money on his bookings */
      paid: number;
      /** confirmed outstanding (live bookings + approved cancellation fees) */
      owes: number;
      over: number;
      profit: number | null;
      pending?: number;
      expected?: number;
      penalties?: number;
      penalties_unapproved?: number;
      fees_unapproved_owed?: number;
      profit_realized?: number | null;
      profit_expected?: number | null;
      profit_penalties?: number | null;
      sold_realized?: number;
      /** planned to be paid to the hotel / supplier directly — not owed to us (owner 2026-11-29) */
      at_supplier?: number;
      /** back from a booking that went down, waiting for finance (balance or refund) */
      held_for_finance?: number;
    }[];
    bookings_total?: number;
  };
  bookings_total?: number;
  bookings: CustomerBooking[];
  installments: {
    anchor: string;
    ref: string | null;
    reservation_id: string;
    currency: string;
    total: number;
    left: number;
    late_count: number;
    late_amount: number;
    next: { date: string; way: string; left: number } | null;
    items: {
      id: string;
      date: string;
      amount: number;
      way: string;
      left: number;
      status: string;
    }[];
  }[];
  payments: CustomerPayment[];
  notes: {
    kind: string;
    date: string | null;
    amount: number | null;
    currency: string | null;
    refs: string[] | null;
    note: string;
    at: string;
    by: string | null;
  }[];
  requests: {
    id: string;
    ref: string;
    status: string;
    amount: number;
    currency: string;
    at: string;
    note: string;
    by: string | null;
  }[];
  web_requests: {
    id: string;
    ref: string;
    status: string;
    title: string | null;
    at: string;
    reservation_id: string | null;
  }[];
  activity: CustomerActivity[];
};

/** What a customer books, in the owner's words. */
export const BOOK_KIND: Record<string, string> = {
  hotel: "فنادق",
  transport: "نقل",
  flight: "طيران",
  visa: "تأشيرات",
  umrah: "عمرة",
  hajj: "حج",
  daytrip: "رحلات اليوم",
  other: "خدمات أخرى",
};

export type CustFilter =
  | "all"
  | "company"
  | "authority"
  | "individual"
  | "credit"
  | "owes"
  | "late"
  | "balance"
  | "supplier"
  | "none";
export const CUST_FILTERS: [CustFilter, string][] = [
  ["all", "الكل"],
  ["company", "شركات"],
  ["authority", "هيئات"],
  ["individual", "أفراد"],
  ["credit", "كريديت"],
  ["owes", "عليه فلوس"],
  ["late", "دفعات متأخرة"],
  ["balance", "ليه رصيد عندنا"],
  ["supplier", "عميل ومورد"],
  ["none", "من غير حجوزات"],
];
export type CustSort = "recent" | "bookings" | "owes" | "name";
export const CUST_SORTS: [CustSort, string][] = [
  ["recent", "آخر حجز"],
  ["bookings", "الأكثر حجوزات"],
  ["owes", "الأكبر مديونية"],
  ["name", "الاسم"],
];

export const moneySum = (m: Money | null | undefined) =>
  Object.values(m ?? {}).reduce((s, v) => s + Number(v), 0);

export function matchesCust(r: CustomerRow, f: CustFilter) {
  switch (f) {
    case "all":
      return true;
    case "company":
      return custKind(r) === "company";
    case "authority":
      return custKind(r) === "authority";
    case "individual":
      return r.is_individual;
    case "credit":
      return r.payment_mode === "credit";
    case "owes":
      return moneySum(r.owes) > 0;
    case "late":
      return r.late > 0;
    case "balance":
      return Number(r.balance) > 0;
    case "supplier":
      return r.is_supplier;
    case "none":
      return r.bookings === 0;
  }
}

export function filterCustomers(
  rows: readonly CustomerRow[],
  opt: { q: string; filter: CustFilter; sort: CustSort; demo: boolean },
) {
  const words = fold(opt.q).split(" ").filter(Boolean);
  const digits = opt.q.replace(/\D/g, "");
  const out = rows.filter((r) => {
    if (!opt.demo && r.is_demo) return false;
    if (!matchesCust(r, opt.filter)) return false;
    if (words.length === 0) return true;
    if (digits.length >= 4 && (r.contact?.phone ?? "").replace(/\D/g, "").includes(digits))
      return true;
    const hay = fold(
      [r.name, r.code, r.category ?? "", r.contact?.name ?? "", r.contact?.phone ?? ""].join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
  const by: Record<CustSort, (a: CustomerRow, b: CustomerRow) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, "ar"),
    bookings: (a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name, "ar"),
    recent: (a, b) =>
      (b.last_booked ?? "").localeCompare(a.last_booked ?? "") ||
      a.name.localeCompare(b.name, "ar"),
    owes: (a, b) => moneySum(b.owes) - moneySum(a.owes),
  };
  return [...out].sort(by[opt.sort]);
}

/** Totals for the cards on top of «كل العملاء» (owner 2026-12-01), per currency; demo rows follow the switch. */
export function custTotals(rows: readonly CustomerRow[], demo: boolean) {
  const add = (m: Record<string, number>, cur: string, v: number) => {
    if (Math.abs(v) > 0.005) m[cur] = Math.round(((m[cur] ?? 0) + v) * 100) / 100;
  };
  const t = {
    sold: {} as Record<string, number>,
    soldDone: {} as Record<string, number>,
    soldExpected: {} as Record<string, number>,
    owes: {} as Record<string, number>,
    balance: {} as Record<string, number>,
    bookings: 0,
    done: 0,
    live: 0,
    cancelled: 0,
    owing: 0,
    withBalance: 0,
  };
  for (const r of rows) {
    if (!demo && r.is_demo) continue;
    for (const [c, v] of Object.entries(r.sold ?? {})) add(t.sold, c, Number(v));
    for (const [c, v] of Object.entries(r.sold_done ?? {})) add(t.soldDone, c, Number(v));
    for (const [c, v] of Object.entries(r.sold ?? {}))
      add(t.soldExpected, c, Number(v) - Number(r.sold_done?.[c] ?? 0));
    for (const [c, v] of Object.entries(r.owes ?? {})) add(t.owes, c, Number(v));
    if (Number(r.balance) > 0) {
      add(t.balance, r.currency || "EGP", Number(r.balance));
      t.withBalance++;
    }
    if (moneySum(r.owes) > 0) t.owing++;
    t.bookings += r.bookings;
    t.done += r.done ?? 0;
    t.cancelled += r.cancelled ?? 0;
  }
  t.live = Math.max(t.bookings - t.done, 0);
  return t;
}

export function custCounts(rows: readonly CustomerRow[], demo: boolean) {
  const shown = rows.filter((r) => demo || !r.is_demo);
  return Object.fromEntries(
    CUST_FILTERS.map(([k]) => [k, shown.filter((r) => matchesCust(r, k)).length]),
  ) as Record<CustFilter, number>;
}

/** Bookings tab filter. */
export type CBookFilter = "all" | "live" | "upcoming" | "owes" | "done" | "cancelled";
export const CBOOK_FILTERS: [CBookFilter, string][] = [
  ["all", "الكل"],
  ["live", "شغالة"],
  ["upcoming", "جاية"],
  ["owes", "عليها فلوس"],
  ["done", "خلصت"],
  ["cancelled", "ملغية"],
];
export function filterCustBookings(
  list: readonly CustomerBooking[],
  f: CBookFilter,
  today: string,
) {
  return list.filter((b) => {
    if (f === "all") return true;
    if (f === "cancelled") return b.cancelled;
    if (b.cancelled) return false;
    if (f === "live") return ["awaiting", "hotel_confirmation", "confirmed"].includes(b.stage);
    if (f === "upcoming") return (b.start ?? "") >= today;
    if (f === "owes") return Number(b.owes) > 0;
    return b.stage === "checked_in" || (b.end ?? b.start ?? "9999") < today;
  });
}

const NOTE_KIND: Record<string, string> = {
  reminder: "تذكير بالدفع",
  promise: "وعد بالدفع",
  note: "ملاحظة تحصيل",
};
const REQ_KIND: Record<string, string> = {
  customer_withdrawal: "طلب سحب من رصيده",
  customer_refund: "طلب رد فلوس",
};
const REQ_STATUS: Record<string, string> = {
  pending: "مستني موافقة",
  approved: "اتوافق عليه",
  rejected: "اترفض",
  executed: "اتحول",
  cancelled: "اتلغى",
};
const WEB_STATUS: Record<string, string> = {
  new: "جديد",
  in_progress: "بيتشغل عليه",
  converted: "اتحول لحجز",
  rejected: "اترفض",
};
const MONEY_KIND: Record<string, string> = {
  ...DOC_KINDS,
  receipt: "فلوس دخلت منه",
  customer_refund: "فلوس رجعتله",
  direct_payment: "دفع في الفندق / للمورد",
};

/** One line of «كل الحركات» in words. */
export function activityText(a: CustomerActivity): {
  title: string;
  tone: "money" | "out" | "bad" | "plain";
} {
  switch (a.type) {
    case "event":
      return {
        title: EVENT_TEXT[a.event ?? ""] ?? a.event ?? "",
        tone: a.event === "cancelled" || a.event === "transfer_rejected" ? "bad" : "plain",
      };
    case "money": {
      const reversed = a.status === "reversed" || a.status === "cancelled";
      return {
        title:
          (MONEY_KIND[a.kind ?? ""] ?? a.kind ?? "") +
          (reversed ? " (اتلغت)" : a.status === "draft" ? " (مسودة)" : ""),
        tone: reversed ? "bad" : a.kind === "customer_refund" ? "out" : "money",
      };
    }
    case "note":
      return { title: NOTE_KIND[a.kind ?? ""] ?? "ملاحظة", tone: "plain" };
    case "request":
      return {
        title: `${REQ_KIND[a.kind ?? ""] ?? "طلب تحويل"} — ${REQ_STATUS[a.status ?? ""] ?? a.status ?? ""}`,
        tone: "out",
      };
    case "web":
      return {
        title: `طلب من الموقع — ${WEB_STATUS[a.status ?? ""] ?? a.status ?? ""}`,
        tone: "plain",
      };
  }
}

export type ActFilter = "all" | "bookings" | "money" | "follow";
export const ACT_FILTERS: [ActFilter, string][] = [
  ["all", "كل الحركات"],
  ["bookings", "الحجوزات"],
  ["money", "الفلوس"],
  ["follow", "متابعة وطلبات"],
];
export function filterActivity(list: readonly CustomerActivity[], f: ActFilter) {
  if (f === "all") return list;
  if (f === "bookings") return list.filter((a) => a.type === "event");
  if (f === "money") return list.filter((a) => a.type === "money");
  return list.filter((a) => a.type === "note" || a.type === "request" || a.type === "web");
}

/** A WhatsApp reminder for what the customer still owes. */
export function reminderText(
  name: string,
  owes: { currency: string; v: number }[],
  fmt: (n: number, c: string) => string,
) {
  const amounts = owes.map((o) => fmt(o.v, o.currency)).join(" + ");
  return `أهلاً ${name}، ده تذكير ودي إن فاضل على حضرتك ${amounts} على حجوزاتك معانا. لو حضرتك حوّلت، ابعتلنا صورة التحويل. شكراً ليك.`;
}

/** Egyptian mobiles 01xxxxxxxxx → 201xxxxxxxxx for wa.me. */
export const waNumber = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  if (/^01\d{9}$/.test(d)) return `2${d}`;
  return d.replace(/^00/, "");
};
