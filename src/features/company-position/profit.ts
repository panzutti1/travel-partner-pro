// «تحليل الربح» inside «المركز المالي» (owner 2026-12-15, «Valley X – Financial Center: Profit Analysis Section»).
// Pure helpers — no figure is computed another way than the books:
//  • the headline totals are the «قائمة الدخل» figures (`ledger_monthly` → `incomeStatement()`, the same call as the
//    income tab and `/income-statement`), so revenue / cost / expenses / net here always equal the income statement;
//  • the split by customer / supplier / service / day reads the SAME ledger lines: every booking line that started is
//    posted by `ops_private.ledger_sync` as ONE recognition entry per service line (`ledger_entries.source =
//    'recognition'`, `ledger_lines.line_id`): Dr 1200 customers (party = the booking's customer) / Cr 4xxx revenue,
//    Dr 5xxx cost / Cr 2100 suppliers (party = the line's supplier). Cancelled lines move to 4800 / 5800 (the fee), and
//    a later change is a correcting entry on the same line — so summing the lines of a period by `line_id` is exactly
//    what the books recognised in that period: deposits, advances and supplier payments never touch these accounts,
//    nothing is counted twice, cancelled bookings count only their approved fee.
//  • revenue / cost NOT tied to a booking (other income 4900, manual additions 4940, …) stays apart as «غير مرتبط بحجز»
//    so the parts always add up to the total.
// Operating expenses carry no customer / service / supplier on the books, so they are NOT spread over them (shown as
// «غير متاح»); net profit exists only for the company and per period.

export type Gran = "day" | "week" | "month" | "quarter" | "year";
export const GRANS: { key: Gran; label: string }[] = [
  { key: "day", label: "يومي" },
  { key: "week", label: "أسبوعي" },
  { key: "month", label: "شهري" },
  { key: "quarter", label: "ربع سنوي" },
  { key: "year", label: "سنوي" },
];

export type QuickRange =
  "yesterday" | "today" | "last7" | "last30" | "month" | "lastMonth" | "quarter" | "year";
export const QUICK: { key: QuickRange; label: string }[] = [
  { key: "yesterday", label: "أمس" },
  { key: "today", label: "اليوم" },
  { key: "last7", label: "آخر 7 أيام" },
  { key: "last30", label: "آخر 30 يوم" },
  { key: "month", label: "هذا الشهر" },
  { key: "lastMonth", label: "الشهر الماضي" },
  { key: "quarter", label: "هذا الربع" },
  { key: "year", label: "هذه السنة" },
];

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => iso(new Date(day(s).getTime() + n * 86_400_000));
const monthEnd = (y: number, m0: number) => iso(new Date(Date.UTC(y, m0 + 1, 0)));
export const daysBetween = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / 86_400_000) + 1;

/** the dates of a quick range, ending today (Cairo day passed in) */
export function quickRange(q: QuickRange, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7)) - 1;
  switch (q) {
    case "yesterday": {
      const d = addDays(today, -1);
      return { from: d, to: d };
    }
    case "today":
      return { from: today, to: today };
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "last30":
      return { from: addDays(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "lastMonth": {
      const d = new Date(Date.UTC(y, m0 - 1, 1));
      return { from: iso(d), to: monthEnd(d.getUTCFullYear(), d.getUTCMonth()) };
    }
    case "quarter": {
      const qm = Math.floor(m0 / 3) * 3;
      return { from: iso(new Date(Date.UTC(y, qm, 1))), to: today };
    }
    case "year":
      return { from: `${y}-01-01`, to: today };
  }
}

export function quickOf(from: string, to: string, today: string): QuickRange | null {
  for (const q of QUICK) {
    const r = quickRange(q.key, today);
    if (r.from === from && r.to === to) return q.key;
  }
  return null;
}

/** a day `n` months earlier, the day kept inside the month (31 → 30 / 28) */
function shiftMonths(d: string, n: number): string {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7)) - 1 + n;
  const dd = Number(d.slice(8, 10));
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(dd, last))));
}

/** «الفترة السابقة المماثلة»: the same stretch of the month / quarter / year before for those ranges, the whole month
 *  before «الشهر الماضي», otherwise the same number of days right before */
export function previousPeriod(
  q: QuickRange | null,
  from: string,
  to: string,
): { from: string; to: string } {
  if (q === "month") return { from: shiftMonths(from, -1), to: shiftMonths(to, -1) };
  if (q === "lastMonth") {
    const d = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 2, 1));
    return { from: iso(d), to: monthEnd(d.getUTCFullYear(), d.getUTCMonth()) };
  }
  if (q === "quarter") return { from: shiftMonths(from, -3), to: shiftMonths(to, -3) };
  if (q === "year") return { from: shiftMonths(from, -12), to: shiftMonths(to, -12) };
  const len = daysBetween(from, to);
  const pto = addDays(from, -1);
  return { from: addDays(pto, -(len - 1)), to: pto };
}

// ------------------------------------------------------------------ ledger lines → facts

export type AccKind = "revenue" | "cost" | "expense";
/** one P&L ledger line as read (amount = debit − credit in the chosen view: pounds for «كل العملات», else that currency) */
export type PlRawLine = {
  date: string;
  source: string;
  account_id: string;
  type: AccKind;
  system_key: string | null;
  party_id: string | null;
  reservation_id: string | null;
  line_id: string | null;
  amount: number;
};
/** a customer / supplier line of a recognition entry (it carries the party; no P&L amount) */
export type PartyTag = {
  line_id: string;
  side: "customer" | "supplier";
  party_id: string | null;
  reservation_id: string | null;
};
/** what a booking line is (from the reservation tables, read under their own row security) */
export type LineMeta = {
  line_id: string;
  kind: "stay" | "transfer" | "extra";
  service_kind: string | null;
  title: string;
  reservation_id: string;
  supplier_id: string | null;
};
export type ResMeta = { id: string; ref: string; customer_id: string | null };

export type Fact = {
  line_id: string;
  reservation_id: string | null;
  ref: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  category: Category;
  title: string;
  /** the books moved it to «إلغاء» (only the fee counts) */
  cancelled: boolean;
  revenue: number;
  cost: number;
  gross: number;
  /** last recognition day in the period (for the drill lists) */
  date: string;
};

export type Category =
  "hotels" | "trips" | "transport" | "flights" | "umrah" | "hajj" | "visa" | "other" | "unknown";
export const CATEGORY_LABEL: Record<Category, string> = {
  hotels: "الفنادق والإقامة",
  trips: "الرحلات والجولات",
  transport: "النقل والانتقالات",
  flights: "الطيران",
  umrah: "العمرة",
  hajj: "الحج",
  visa: "التأشيرات",
  other: "خدمات أخرى",
  unknown: "غير محدد",
};
export function categoryOf(m: Pick<LineMeta, "kind" | "service_kind"> | undefined): Category {
  if (!m) return "unknown";
  if (m.kind === "stay") return "hotels";
  if (m.kind === "transfer") return "transport";
  switch (m.service_kind) {
    case "hotel":
      return "hotels";
    case "daytrip":
      return "trips";
    case "transport":
      return "transport";
    case "flight":
      return "flights";
    case "umrah":
      return "umrah";
    case "hajj":
      return "hajj";
    case "visa":
      return "visa";
    default:
      return "other";
  }
}

export type Books = {
  facts: Fact[];
  /** revenue / cost of the period not tied to a booking line */
  unlinkedRevenue: number;
  unlinkedCost: number;
  expenses: number;
  revenue: number;
  cost: number;
};

/** sums the period's P&L lines: booking lines by `line_id`, the rest apart */
export function buildBooks(
  lines: readonly PlRawLine[],
  tags: readonly PartyTag[],
  meta: ReadonlyMap<string, LineMeta>,
  res: ReadonlyMap<string, ResMeta>,
): Books {
  const by = new Map<string, Fact>();
  let unlinkedRevenue = 0;
  let unlinkedCost = 0;
  let expenses = 0;
  let revenue = 0;
  let cost = 0;
  const cust = new Map<string, string>();
  const sup = new Map<string, string>();
  for (const t of tags) {
    if (!t.party_id) continue;
    (t.side === "customer" ? cust : sup).set(t.line_id, t.party_id);
  }
  for (const l of lines) {
    const v = l.type === "revenue" ? -l.amount : l.amount;
    if (l.type === "expense") {
      expenses += v;
      continue;
    }
    if (l.type === "revenue") revenue += v;
    else cost += v;
    if (l.source !== "recognition" || !l.line_id) {
      if (l.type === "revenue") unlinkedRevenue += v;
      else unlinkedCost += v;
      continue;
    }
    let f = by.get(l.line_id);
    if (!f) {
      const m = meta.get(l.line_id);
      const rid = l.reservation_id ?? m?.reservation_id ?? null;
      const rm = rid ? res.get(rid) : undefined;
      f = {
        line_id: l.line_id,
        reservation_id: rid,
        ref: rm?.ref ?? null,
        customer_id: cust.get(l.line_id) ?? rm?.customer_id ?? null,
        supplier_id: sup.get(l.line_id) ?? m?.supplier_id ?? null,
        category: categoryOf(m),
        title: m?.title ?? "",
        cancelled: false,
        revenue: 0,
        cost: 0,
        gross: 0,
        date: l.date,
      };
      by.set(l.line_id, f);
    }
    if (l.type === "revenue") f.revenue += v;
    else f.cost += v;
    if (Math.abs(v) > 0.004 && (l.system_key === "rev_cancel" || l.system_key === "cost_cancel"))
      f.cancelled = true;
    if (l.date > f.date) f.date = l.date;
  }
  const facts = [...by.values()]
    .map((f) => ({ ...f, revenue: r2(f.revenue), cost: r2(f.cost), gross: r2(f.revenue - f.cost) }))
    .filter((f) => Math.abs(f.revenue) > 0.004 || Math.abs(f.cost) > 0.004);
  return {
    facts,
    unlinkedRevenue: r2(unlinkedRevenue),
    unlinkedCost: r2(unlinkedCost),
    expenses: r2(expenses),
    revenue: r2(revenue),
    cost: r2(cost),
  };
}

// ------------------------------------------------------------------ groups

export type Group = {
  key: string;
  label: string;
  revenue: number;
  cost: number;
  gross: number;
  margin: number | null;
  bookings: number;
  lines: number;
  /** gross ÷ bookings */
  avg: number | null;
  /** share of the company's gross profit, % (null when the company's gross ≤ 0) */
  share: number | null;
  /** share of total direct cost, % */
  costShare: number | null;
  /** share of revenue, % */
  revShare: number | null;
};

export const ratio = (part: number, base: number): number | null =>
  Math.abs(base) < 0.005 ? null : r1((part / base) * 100);
export function change(prev: number | null | undefined, now: number): number | null {
  if (prev == null || Math.abs(prev) < 0.005) return null;
  return r1(((now - prev) / Math.abs(prev)) * 100);
}

export const NONE = "-";

export function groupFacts(
  facts: readonly Fact[],
  keyOf: (f: Fact) => string | null,
  labelOf: (key: string) => string,
): Group[] {
  const m = new Map<string, { g: Group; res: Set<string> }>();
  let tRev = 0;
  let tCost = 0;
  let tGross = 0;
  for (const f of facts) {
    tRev += f.revenue;
    tCost += f.cost;
    tGross += f.gross;
    const k = keyOf(f) ?? NONE;
    let x = m.get(k);
    if (!x) {
      x = {
        g: {
          key: k,
          label: labelOf(k),
          revenue: 0,
          cost: 0,
          gross: 0,
          margin: null,
          bookings: 0,
          lines: 0,
          avg: null,
          share: null,
          costShare: null,
          revShare: null,
        },
        res: new Set(),
      };
      m.set(k, x);
    }
    x.g.revenue += f.revenue;
    x.g.cost += f.cost;
    x.g.lines += 1;
    if (f.reservation_id) x.res.add(f.reservation_id);
  }
  return [...m.values()]
    .map(({ g, res }) => {
      const revenue = r2(g.revenue);
      const cost = r2(g.cost);
      const gross = r2(revenue - cost);
      const bookings = res.size;
      return {
        ...g,
        revenue,
        cost,
        gross,
        bookings,
        margin: ratio(gross, revenue),
        avg: bookings ? r2(gross / bookings) : null,
        share: tGross > 0.004 ? r1((gross / tGross) * 100) : null,
        costShare: ratio(cost, tCost),
        revShare: ratio(revenue, tRev),
      };
    })
    .sort((a, b) => b.gross - a.gross);
}

/** bookings (not lines) that lost money in the period, worst first */
export type LossBooking = {
  reservation_id: string;
  ref: string;
  customer_id: string | null;
  revenue: number;
  cost: number;
  gross: number;
};
export function lossBookings(facts: readonly Fact[]): LossBooking[] {
  const m = new Map<string, LossBooking>();
  for (const f of facts) {
    if (!f.reservation_id) continue;
    let b = m.get(f.reservation_id);
    if (!b) {
      b = {
        reservation_id: f.reservation_id,
        ref: f.ref ?? "—",
        customer_id: f.customer_id,
        revenue: 0,
        cost: 0,
        gross: 0,
      };
      m.set(f.reservation_id, b);
    }
    b.revenue = r2(b.revenue + f.revenue);
    b.cost = r2(b.cost + f.cost);
    b.gross = r2(b.revenue - b.cost);
  }
  return [...m.values()].filter((b) => b.gross < -0.004).sort((a, b) => a.gross - b.gross);
}

// ------------------------------------------------------------------ time

/** the bucket a day falls in; weeks start on Saturday (the Egyptian working week) */
export function bucketOf(d: string, g: Gran): string {
  if (g === "day") return d;
  if (g === "month") return d.slice(0, 7);
  if (g === "year") return d.slice(0, 4);
  if (g === "quarter")
    return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  const wd = day(d).getUTCDay(); // 0 Sun … 6 Sat
  return addDays(d, -((wd + 1) % 7));
}
const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
export function bucketLabel(b: string, g: Gran): string {
  if (g === "day") return `${Number(b.slice(8, 10))}/${Number(b.slice(5, 7))}`;
  if (g === "week") return `أسبوع ${Number(b.slice(8, 10))}/${Number(b.slice(5, 7))}`;
  if (g === "month") return `${AR_MONTHS[Number(b.slice(5, 7)) - 1]} ${b.slice(0, 4)}`;
  if (g === "quarter") return `${b.slice(5)} ${b.slice(0, 4)}`;
  return b;
}
/** every bucket between two days, in order */
export function bucketsBetween(from: string, to: string, g: Gran, max = 400): string[] {
  const out: string[] = [];
  let d = from;
  let last = "";
  while (d <= to && out.length < max) {
    const b = bucketOf(d, g);
    if (b !== last) {
      out.push(b);
      last = b;
    }
    d =
      g === "day" || g === "week"
        ? addDays(d, g === "day" ? 1 : 7 - ((day(d).getUTCDay() + 1) % 7))
        : g === "month"
          ? iso(new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1)))
          : g === "quarter"
            ? iso(
                new Date(
                  Date.UTC(
                    Number(d.slice(0, 4)),
                    (Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1) * 3,
                    1,
                  ),
                ),
              )
            : `${Number(d.slice(0, 4)) + 1}-01-01`;
  }
  return out;
}

export type Point = {
  bucket: string;
  label: string;
  revenue: number;
  cost: number;
  gross: number;
  expenses: number;
  net: number;
  margin: number | null;
};
/** revenue / direct cost / gross / expenses / net per bucket, straight from the ledger lines (`only` = keep just the
 *  booking lines of one service, customer or supplier — then expenses and unlinked figures are left out) */
export function timeline(
  lines: readonly PlRawLine[],
  from: string,
  to: string,
  g: Gran,
  only?: ReadonlySet<string> | null,
): Point[] {
  const keys = bucketsBetween(from, to, g);
  const m = new Map<string, { revenue: number; cost: number; expenses: number }>(
    keys.map((k) => [k, { revenue: 0, cost: 0, expenses: 0 }]),
  );
  for (const l of lines) {
    if (only && (l.source !== "recognition" || !l.line_id || !only.has(l.line_id))) continue;
    const x = m.get(bucketOf(l.date, g));
    if (!x) continue;
    if (l.type === "revenue") x.revenue -= l.amount;
    else if (l.type === "cost") x.cost += l.amount;
    else x.expenses += l.amount;
  }
  return keys.map((k) => {
    const x = m.get(k) ?? { revenue: 0, cost: 0, expenses: 0 };
    const revenue = r2(x.revenue);
    const cost = r2(x.cost);
    const gross = r2(revenue - cost);
    const expenses = r2(x.expenses);
    const net = r2(gross - expenses);
    return {
      bucket: k,
      label: bucketLabel(k, g),
      revenue,
      cost,
      gross,
      expenses,
      net,
      margin: ratio(net, revenue),
    };
  });
}

/** the biggest bucket-to-bucket moves of net profit, with what moved most (revenue, cost or expenses) */
export type Move = { label: string; delta: number; cause: string };
export function bigMoves(pts: readonly Point[], money: (v: number) => string, n = 3): Move[] {
  const out: Move[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (!a || !b) continue;
    const delta = r2(b.net - a.net);
    if (Math.abs(delta) < 0.005) continue;
    const parts = [
      { k: "الإيرادات", d: r2(b.revenue - a.revenue), up: true },
      { k: "تكلفة الخدمات", d: r2(b.cost - a.cost), up: false },
      { k: "المصروفات التشغيلية", d: r2(b.expenses - a.expenses), up: false },
    ].sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    const p = parts[0];
    const cause =
      p && Math.abs(p.d) > 0.004
        ? `${p.d > 0 ? "زيادة" : "انخفاض"} ${p.k} بمقدار ${money(Math.abs(p.d))}`
        : "";
    out.push({ label: b.label, delta, cause });
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, n);
}

// ------------------------------------------------------------------ the story

export type Totals = {
  revenue: number;
  cost: number;
  gross: number;
  expenses: number;
  net: number;
};
const pctTxt = (p: number) => `${p > 0 ? "+" : ""}${p}%`;

/** the executive sentence: what happened and why, only from computed figures */
export function executiveInsight(
  now: Totals,
  prev: Totals | null,
  money: (v: number) => string,
): string {
  if (Math.abs(now.revenue) < 0.005 && Math.abs(now.cost) < 0.005 && Math.abs(now.expenses) < 0.005)
    return "لا توجد قيود إيرادات أو تكاليف أو مصروفات في هذه الفترة.";
  const gm = ratio(now.gross, now.revenue);
  const nm = ratio(now.net, now.revenue);
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  const nc = prev ? change(prev.net, now.net) : null;
  if (prev && rc !== null && nc !== null) {
    const cr = ratio(now.cost, now.revenue);
    const pcr = ratio(prev.cost, prev.revenue);
    const er = ratio(now.expenses, now.revenue);
    const per = ratio(prev.expenses, prev.revenue);
    const costUp = cr !== null && pcr !== null ? r1(cr - pcr) : 0;
    const expUp = er !== null && per !== null ? r1(er - per) : 0;
    const cause =
      costUp > 0.5 && costUp >= expUp
        ? `نتيجة زيادة تكلفة الموردين (من ${pcr}% إلى ${cr}% من الإيرادات)`
        : expUp > 0.5
          ? `نتيجة زيادة المصروفات التشغيلية (من ${per}% إلى ${er}% من الإيرادات)`
          : costUp < -0.5 || expUp < -0.5
            ? "مع تحسن نسبة التكلفة إلى الإيرادات"
            : "";
    const revWord =
      rc >= 0
        ? `ارتفع إجمالي الإيرادات بنسبة ${Math.abs(rc)}%`
        : `انخفض إجمالي الإيرادات بنسبة ${Math.abs(rc)}%`;
    let netWord: string;
    if (rc > 0 && nc >= 0 && nc < rc) netWord = `، لكن صافي الربح ارتفع بنسبة ${nc}% فقط`;
    else if (rc > 0 && nc < 0) netWord = `، بينما انخفض صافي الربح بنسبة ${Math.abs(nc)}%`;
    else if (nc >= 0) netWord = `، وارتفع صافي الربح بنسبة ${nc}%`;
    else netWord = `، وانخفض صافي الربح بنسبة ${Math.abs(nc)}%`;
    return `${revWord}${netWord}${cause ? ` ${cause}` : ""}. صافي الربح ${money(now.net)}${nm !== null ? ` بهامش ${nm}%` : ""}.`;
  }
  const parts = [
    `حققت الشركة إيرادات ${money(now.revenue)} بتكلفة خدمات ${money(now.cost)}، فكان مجمل الربح ${money(now.gross)}${gm !== null ? ` (هامش ${gm}%)` : ""}.`,
  ];
  const eat = ratio(now.expenses, now.gross);
  if (now.gross > 0.004 && eat !== null)
    parts.push(
      `استهلكت المصروفات التشغيلية ${eat}% من مجمل الربح، ${now.net >= 0 ? `فبقي صافي ربح ${money(now.net)}` : `فكانت النتيجة خسارة صافية ${money(-now.net)}`}${nm !== null ? ` (${nm}% من الإيرادات)` : ""}.`,
    );
  else
    parts.push(
      now.net >= 0 ? `صافي الربح ${money(now.net)}.` : `النتيجة خسارة صافية ${money(-now.net)}.`,
    );
  parts.push("لا توجد قيود في الفترة السابقة للمقارنة.");
  return parts.join(" ");
}

export type Target =
  | { type: "service"; key: string }
  | { type: "customer"; key: string }
  | { type: "supplier"; key: string }
  | { type: "losses" };
export type Insight = {
  level: "critical" | "warning" | "positive" | "info";
  title: string;
  /** what the figures say + why it appeared */
  text: string;
  target?: Target;
};

export type Story = {
  now: Totals;
  prev: Totals | null;
  services: Group[];
  customers: Group[];
  suppliers: Group[];
  prevServices: Group[] | null;
  losses: LossBooking[];
  points: Point[];
  gran: Gran;
  topExpense: { name: string; amount: number } | null;
};

/** the margin of the booking lines only (other income, not tied to a booking, left out) — the yardstick per service */
export function bookingMargin(services: readonly Group[]): number | null {
  const rev = services.reduce((a, g) => a + g.revenue, 0);
  const gross = services.reduce((a, g) => a + g.gross, 0);
  return ratio(gross, rev);
}

/** «أهم الاستنتاجات والتنبيهات»: each item only when its own calculation says so, with the reason */
export function insights(s: Story, money: (v: number) => string): Insight[] {
  const out: Insight[] = [];
  const { now, prev } = s;
  const rc = prev ? change(prev.revenue, now.revenue) : null;
  const nc = prev ? change(prev.net, now.net) : null;
  const avgMargin = bookingMargin(s.services);

  if (rc !== null && nc !== null && rc > 0 && now.net < prev!.net)
    out.push({
      level: "critical",
      title: "الإيرادات ترتفع والربح ينخفض",
      text: `الإيرادات ${pctTxt(rc)} لكن صافي الربح ${pctTxt(nc)} مقارنة بالفترة السابقة — التكلفة أو المصروفات تزيد أسرع من الإيرادات.`,
    });
  else if (nc !== null && nc < 0)
    out.push({
      level: "warning",
      title: "انخفاض صافي الربح عن الفترة السابقة",
      text: `صافي الربح ${money(now.net)} مقابل ${money(prev!.net)} (${pctTxt(nc)}).`,
    });
  if (now.net < -0.004)
    out.push({
      level: "critical",
      title: "الفترة خاسرة",
      text: `صافي الربح ${money(now.net)}: تكلفة الخدمات والمصروفات التشغيلية أكبر من الإيرادات.`,
    });

  for (const g of s.services.filter((x) => x.gross < -0.004 && x.key !== NONE))
    out.push({
      level: "critical",
      title: `خدمة تحقق خسارة: ${g.label}`,
      text: `إيراداتها ${money(g.revenue)} وتكلفتها ${money(g.cost)}، أي خسارة ${money(-g.gross)} على ${g.bookings} حجز.`,
      target: { type: "service", key: g.key },
    });
  const lossCust = s.customers.filter((x) => x.gross < -0.004 && x.key !== NONE);
  if (lossCust.length)
    out.push({
      level: "critical",
      title:
        lossCust.length === 1
          ? `عميل يحقق خسارة: ${lossCust[0]!.label}`
          : `${lossCust.length} عملاء يحققون خسائر`,
      text: `${lossCust
        .slice(0, 3)
        .map((c) => `${c.label} (${money(c.gross)})`)
        .join("، ")}${lossCust.length > 3 ? " …" : ""} — تكلفة خدماتهم أكبر من سعر البيع.`,
      target:
        lossCust.length === 1 ? { type: "customer", key: lossCust[0]!.key } : { type: "losses" },
    });
  if (s.losses.length)
    out.push({
      level: "warning",
      title: `${s.losses.length} حجز بخسارة`,
      text: `إجمالي الخسارة على هذه الحجوزات ${money(s.losses.reduce((a, b) => a + b.gross, 0))}؛ أكبرها ${s.losses[0]!.ref} (${money(s.losses[0]!.gross)}).`,
      target: { type: "losses" },
    });

  if (prev && s.prevServices) {
    const pm = new Map(s.prevServices.map((g) => [g.key, g]));
    for (const g of s.services) {
      const p = pm.get(g.key);
      if (!p || g.margin === null || p.margin === null) continue;
      const grow = change(p.revenue, g.revenue);
      if (grow !== null && grow > 0 && g.margin < p.margin - 1)
        out.push({
          level: "warning",
          title: `${g.label}: الإيرادات ترتفع والهامش ينخفض`,
          text: `الإيرادات ${pctTxt(grow)} لكن الهامش نزل من ${p.margin}% إلى ${g.margin}%.`,
          target: { type: "service", key: g.key },
        });
    }
  }
  const cr = ratio(now.cost, now.revenue);
  const pcr = prev ? ratio(prev.cost, prev.revenue) : null;
  if (cr !== null && pcr !== null && cr > pcr + 1)
    out.push({
      level: "warning",
      title: "ارتفاع تكلفة الموردين مقارنة بالإيرادات",
      text: `تكلفة الخدمات أصبحت ${cr}% من الإيرادات بدلًا من ${pcr}% في الفترة السابقة.`,
    });
  if (avgMargin !== null)
    for (const g of s.services) {
      if (g.key === NONE || g.margin === null || g.gross < 0) continue;
      if ((g.revShare ?? 0) >= 20 && g.margin < Math.min(avgMargin * 0.6, avgMargin - 3))
        out.push({
          level: "warning",
          title: `إيرادات عالية بهامش منخفض: ${g.label}`,
          text: `تمثل ${g.revShare}% من الإيرادات لكن هامشها ${g.margin}% مقابل ${avgMargin}% لمتوسط الحجوزات.`,
          target: { type: "service", key: g.key },
        });
    }

  const ts = s.services.find((g) => g.key !== NONE && g.gross > 0);
  if (ts)
    out.push({
      level: "positive",
      title: `أكثر خدمة تحقق ربحًا: ${ts.label}`,
      text: `مجمل ربح ${money(ts.gross)}${ts.share !== null ? ` = ${ts.share}% من مجمل الربح` : ""} بهامش ${ts.margin ?? "—"}% على ${ts.bookings} حجز.`,
      target: { type: "service", key: ts.key },
    });
  const tc = s.customers.find((g) => g.key !== NONE && g.gross > 0);
  if (tc)
    out.push({
      level: "positive",
      title: `أكثر عميل يساهم في الأرباح: ${tc.label}`,
      text: `مجمل ربح ${money(tc.gross)}${tc.share !== null ? ` (${tc.share}% من مجمل الربح)` : ""} من ${tc.bookings} حجز.`,
      target: { type: "customer", key: tc.key },
    });
  if (tc && tc.share !== null && tc.share >= 40)
    out.push({
      level: "info",
      title: "تركّز الأرباح في عميل واحد",
      text: `${tc.label} وحده ${tc.share}% من مجمل الربح — أي تغيير في تعامله يؤثر بقوة على النتيجة.`,
      target: { type: "customer", key: tc.key },
    });
  const tsup = [...s.suppliers].filter((g) => g.key !== NONE).sort((a, b) => b.cost - a.cost)[0];
  if (tsup && tsup.cost > 0.004)
    out.push({
      level: "info",
      title: `أعلى مورد من حيث التكلفة: ${tsup.label}`,
      text: `تكلفته ${money(tsup.cost)}${tsup.costShare !== null ? ` = ${tsup.costShare}% من تكلفة الخدمات` : ""}، وهامش الخدمات التي يقدمها ${tsup.margin ?? "—"}%.`,
      target: { type: "supplier", key: tsup.key },
    });
  const live = s.points.filter((p) => p.revenue || p.cost || p.expenses);
  if (live.length >= 2) {
    const best = [...live].sort((a, b) => b.net - a.net)[0]!;
    const worst = [...live].sort((a, b) => a.net - b.net)[0]!;
    out.push({
      level: "info",
      title: "أعلى وأقل فترة ربحًا",
      text: `الأعلى ${best.label} (${money(best.net)})، والأقل ${worst.label} (${money(worst.net)}) — صافي الربح حسب التقسيم ${GRANS.find((g) => g.key === s.gran)?.label}.`,
    });
  }
  const order = { critical: 0, warning: 1, positive: 2, info: 3 } as const;
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/** «توصيات لتحسين الربحية»: suggestions, each tied to a figure computed above */
export function recommendations(s: Story, money: (v: number) => string): string[] {
  const out: string[] = [];
  const avg = bookingMargin(s.services);
  if (avg !== null) {
    const low = s.services.filter(
      (g) => g.key !== NONE && g.margin !== null && g.revenue > 0 && g.margin < avg * 0.6,
    );
    for (const g of low.slice(0, 2))
      out.push(
        `مراجعة أسعار «${g.label}»: هامشها ${g.margin}% مقابل ${avg}% لمتوسط الحجوزات على إيرادات ${money(g.revenue)}.`,
      );
  }
  const sup = [...s.suppliers].filter((g) => g.key !== NONE).sort((a, b) => b.cost - a.cost);
  const ts = sup[0];
  if (ts && (ts.costShare ?? 0) >= 25)
    out.push(
      `إعادة التفاوض مع «${ts.label}»: تكلفته ${ts.costShare}% من إجمالي تكلفة الخدمات (${money(ts.cost)})، وهامش خدماته ${ts.margin ?? "—"}%.`,
    );
  const winners = s.customers.filter((g) => g.key !== NONE && g.gross > 0).slice(0, 3);
  const wShare = winners.reduce((a, g) => a + (g.share ?? 0), 0);
  if (winners.length >= 2 && wShare >= 40)
    out.push(
      `التركيز على العملاء الأعلى ربحية (${winners.map((g) => `«${g.label}»`).join("، ")}): يحققون ${r1(wShare)}% من مجمل الربح.`,
    );
  const topSvc = s.services.find(
    (g) => g.key !== NONE && g.gross > 0 && (g.margin ?? 0) >= (avg ?? 0),
  );
  if (topSvc && (topSvc.share ?? 0) >= 30)
    out.push(
      `التوسع في «${topSvc.label}»: ${topSvc.share}% من مجمل الربح بهامش ${topSvc.margin}% ومتوسط ربح ${money(topSvc.avg ?? 0)} للحجز.`,
    );
  if (s.losses.length)
    out.push(
      `مراجعة ${s.losses.length} حجز تحقق خسائر بإجمالي ${money(s.losses.reduce((a, b) => a + b.gross, 0))} (أكبرها ${s.losses[0]!.ref}).`,
    );
  const eat = ratio(s.now.expenses, s.now.gross);
  if (s.now.gross > 0.004 && eat !== null && eat >= 60)
    out.push(
      `تحسين توزيع المصروفات التشغيلية: تستهلك ${eat}% من مجمل الربح${s.topExpense ? `، وأكبر بند «${s.topExpense.name}» (${money(s.topExpense.amount)})` : ""}.`,
    );
  return out.slice(0, 6);
}
