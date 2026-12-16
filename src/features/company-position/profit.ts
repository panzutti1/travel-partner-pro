// «تحليل الربح» inside «المركز المالي» (owner 2026-12-15; redesign 2026-12-16 «Profit Analysis Redesign & Full-Height
// Details Drawer»: profit only — net profit on top, gross profit by customer / supplier / service under it).
// Pure helpers — no figure is computed another way than the books:
//  • net profit is the «قائمة الدخل» figure (`ledger_monthly` → `incomeStatement()`, the same call as the income tab
//    and `/income-statement`);
//  • gross profit by customer / supplier / service reads the SAME ledger lines: every booking line that started is
//    posted by `ops_private.ledger_sync` as ONE recognition entry per service line (`ledger_entries.source =
//    'recognition'`, `ledger_lines.line_id`): Dr 1200 customers (party = the booking's customer) / Cr 4xxx revenue,
//    Dr 5xxx cost / Cr 2100 suppliers (party = the line's supplier). Cancelled lines move to 4800 / 5800 (the fee), and
//    a later change is a correcting entry on the same line — so summing the lines of a period by `line_id` is exactly
//    what the books recognised in that period: deposits, advances, supplier payments and bookings that haven't started
//    never count, nothing is counted twice, cancelled bookings count only their approved fee.
// Operating expenses carry no customer / service / supplier on the books, so they are NOT spread over them.

export type QuickRange = "today" | "yesterday" | "last7" | "last30";
export const QUICK: { key: QuickRange; label: string }[] = [
  { key: "today", label: "اليوم" },
  { key: "yesterday", label: "أمس" },
  { key: "last7", label: "آخر 7 أيام" },
  { key: "last30", label: "آخر 30 يوم" },
];

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => iso(new Date(day(s).getTime() + n * 86_400_000));
export const daysBetween = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / 86_400_000) + 1;

/** the dates of a quick range, ending today (Cairo day passed in) */
export function quickRange(q: QuickRange, today: string): { from: string; to: string } {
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
  }
}

export function quickOf(from: string, to: string, today: string): QuickRange | null {
  for (const q of QUICK) {
    const r = quickRange(q.key, today);
    if (r.from === from && r.to === to) return q.key;
  }
  return null;
}

/** «الفترة السابقة المماثلة»: the same number of days right before */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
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

/** «أبرز نتيجة»: one sentence from the computed profits only (no revenue / expense figures) */
export function netInsight(
  net: number,
  prevNet: number | null,
  services: readonly Group[],
  prevServices: readonly Group[] | null,
  money: (v: number) => string,
): string {
  const gross = services.reduce((a, g) => a + g.gross, 0);
  if (!services.length && Math.abs(net) < 0.005) return "لا توجد أرباح مسجلة في هذه الفترة.";
  const pct = change(prevNet, net);
  if (pct !== null && prevNet !== null) {
    const pm = new Map((prevServices ?? []).map((g) => [g.key, g.gross]));
    const deltas = services
      .filter((g) => g.key !== NONE)
      .map((g) => ({ g, d: g.gross - (pm.get(g.key) ?? 0) }));
    const up = net >= prevNet;
    const driver = deltas
      .filter((x) => (up ? x.d > 0.004 : x.d < -0.004))
      .sort((a, b) => (up ? b.d - a.d : a.d - b.d))[0];
    const head = `${up ? "ارتفع" : "انخفض"} صافي الربح بنسبة ${Math.abs(pct)}% مقارنة بالفترة السابقة`;
    return driver
      ? `${head}، ${up ? "مدفوعًا بنمو" : "بسبب تراجع"} أرباح ${driver.g.label}.`
      : `${head}.`;
  }
  const top = services.find((g) => g.key !== NONE && g.gross > 0);
  const share = top && gross > 0.004 ? r1((top.gross / gross) * 100) : null;
  const lead =
    net >= 0
      ? `حققت الشركة صافي ربح ${money(net)} من مجمل ربح ${money(r2(gross))}`
      : `الفترة خاسرة: صافي الربح ${money(net)} رغم مجمل ربح ${money(r2(gross))}`;
  return `${lead}${top ? `؛ أكبر مساهمة من ${top.label}${share !== null ? ` (${share}% من مجمل الربح)` : ""}` : ""}. لا توجد قيود في الفترة السابقة للمقارنة.`;
}

// ------------------------------------------------------------------ details drawer helpers

/** Arabic-tolerant name match (alef / yaa / taa marbuta forms, case, extra spaces) */
export function normalizeName(s: string) {
  return s
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** page numbers around the current page (1-based), with gaps as null */
export function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | null)[] = [1];
  const lo = Math.max(2, page - 1);
  const hi = Math.min(pages - 1, page + 1);
  if (lo > 2) out.push(null);
  for (let p = lo; p <= hi; p++) out.push(p);
  if (hi < pages - 1) out.push(null);
  out.push(pages);
  return out;
}
