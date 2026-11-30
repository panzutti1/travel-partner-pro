// «متابعة التحصيل» and «توقع الكاش»: pure helpers (aging, reminder text, weekly forecast).

export type Receivable = {
  /** null = the customer's opening balance / additions still owed (no booking) */
  reservation_id: string | null;
  ref: string;
  customer_id: string | null;
  customer_name: string | null;
  payment_mode: string | null;
  is_demo: boolean;
  phone: string | null;
  currency: string;
  due: number;
  paid: number;
  outstanding: number;
  /** planned to be paid to the hotel / supplier directly: not ours to collect (owner 2026-11-29) */
  at_supplier?: number;
  start_date: string | null;
  end_date: string | null;
  status: string;
  days_late: number | null;
  title: string | null;
  created_by_name: string | null;
};

export type CollectionNote = {
  id: string;
  party_id: string;
  kind: "reminder" | "promise" | "note";
  promised_date: string | null;
  amount: number | null;
  currency: string | null;
  refs: string[];
  note: string;
  created_at: string;
  created_by_name: string | null;
};

export type BucketKey = "upcoming" | "d30" | "d60" | "d90" | "d90p";
export const BUCKETS: { key: BucketKey; label: string }[] = [
  { key: "upcoming", label: "لسه ماجاش ميعاده" },
  { key: "d30", label: "متأخر لحد 30 يوم" },
  { key: "d60", label: "من 31 لـ 60 يوم" },
  { key: "d90", label: "من 61 لـ 90 يوم" },
  { key: "d90p", label: "أكتر من 90 يوم" },
];

/** Money is due by the first service day; days_late = today − that day. */
export function bucketOf(daysLate: number | null): BucketKey {
  const d = daysLate ?? -1;
  if (d <= 0) return "upcoming";
  if (d <= 30) return "d30";
  if (d <= 60) return "d60";
  if (d <= 90) return "d90";
  return "d90p";
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export type CustomerDebt = {
  key: string;
  customer_id: string | null;
  name: string;
  phone: string | null;
  payment_mode: string | null;
  currency: string;
  total: number;
  late: number;
  buckets: Record<BucketKey, number>;
  maxLate: number;
  bookings: Receivable[];
  lastReminder: CollectionNote | null;
  promise: CollectionNote | null;
  tentative: number;
};

/** One row per customer and currency, oldest debt first; promises and the last reminder attached. */
export function groupCustomers(
  rows: readonly Receivable[],
  notes: readonly CollectionNote[],
  today: string,
): CustomerDebt[] {
  const m = new Map<string, CustomerDebt>();
  for (const r of rows) {
    const key = `${r.customer_id ?? "-"}|${r.currency}`;
    let c = m.get(key);
    if (!c) {
      const mine = notes.filter((n) => n.party_id === r.customer_id);
      c = {
        key,
        customer_id: r.customer_id,
        name: r.customer_name ?? "—",
        phone: r.phone,
        payment_mode: r.payment_mode,
        currency: r.currency,
        total: 0,
        late: 0,
        buckets: { upcoming: 0, d30: 0, d60: 0, d90: 0, d90p: 0 },
        maxLate: -Infinity,
        bookings: [],
        lastReminder: mine.find((n) => n.kind === "reminder") ?? null,
        promise: mine.find((n) => n.kind === "promise" && (n.promised_date ?? "") >= today) ?? null,
        tentative: 0,
      };
      m.set(key, c);
    }
    const b = bucketOf(r.days_late);
    c.buckets[b] = r2(c.buckets[b] + r.outstanding);
    c.total = r2(c.total + r.outstanding);
    if (b !== "upcoming") c.late = r2(c.late + r.outstanding);
    if (r.status === "pending_confirmation") c.tentative = r2(c.tentative + r.outstanding);
    c.maxLate = Math.max(c.maxLate, r.days_late ?? -1);
    c.bookings.push(r);
  }
  return [...m.values()].sort((a, b) => b.maxLate - a.maxLate || b.total - a.total);
}

export function agingTotals(list: readonly CustomerDebt[]) {
  const t: Record<BucketKey, number> = { upcoming: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
  for (const c of list)
    for (const k of Object.keys(t) as BucketKey[]) t[k] = r2(t[k] + c.buckets[k]);
  return {
    ...t,
    total: r2(Object.values(t).reduce((s, v) => s + v, 0)),
    late: r2(t.d30 + t.d60 + t.d90 + t.d90p),
  };
}

const money = (v: number, cur: string) =>
  `${new Intl.NumberFormat("en-EG", { maximumFractionDigits: 2 }).format(v)} ${cur === "EGP" ? "جنيه" : cur}`;

/** Friendly WhatsApp reminder listing the bookings, the total and where to transfer. */
export function reminderText(
  c: CustomerDebt,
  company: string,
  banks: readonly { bank: string; number: string; iban?: string; currency?: string }[],
  dateText: (d: string) => string,
): string {
  const onlyBookings = c.bookings.every((b) => b.reservation_id);
  const lines = [
    `أهلاً ${c.name}،`,
    `ده تذكير ودي من ${company} بالمبالغ المتبقية ${onlyBookings ? "على حجوزاتك" : "عليك"}:`,
  ];
  for (const b of c.bookings)
    lines.push(
      `• ${b.ref}${b.title ? ` — ${b.title}` : ""}${b.start_date ? ` (${dateText(b.start_date)})` : ""}: ${money(b.outstanding, b.currency)}`,
    );
  lines.push(`الإجمالي: ${money(c.total, c.currency)}`);
  const acc = banks.filter((x) => !x.currency || x.currency === c.currency);
  if (acc.length) {
    lines.push("تقدر تحوّل على:");
    for (const a of acc.slice(0, 2))
      lines.push(`${a.bank}: ${a.number}${a.iban ? ` — IBAN ${a.iban}` : ""}`);
  }
  lines.push("ولو حوّلت ابعتلنا صورة التحويل. شكرًا ليك 🙏", `— ${company}`);
  return lines.join("\n");
}

// ───────────── cash forecast ─────────────

export type ForecastItem = {
  date: string;
  kind: "customer" | "supplier" | "request" | "expense" | "cheque";
  amount: number;
  currency: string;
  ref: string;
  label: string;
  late: boolean;
  promised: boolean;
  tentative?: boolean;
  id: string;
};
export type Forecast = {
  today: string;
  horizon: string;
  opening: Record<string, number>;
  items: ForecastItem[];
  beyond: Record<string, number>;
};

export const KIND_LABEL: Record<ForecastItem["kind"], string> = {
  customer: "من العملاء",
  supplier: "للموردين",
  request: "طلبات تحويل متوافق عليها",
  expense: "مصروفات ثابتة",
  cheque: "شيكاتنا للموردين",
};

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export type Week = {
  start: string;
  end: string;
  inflow: number;
  outflow: number;
  net: number;
  closing: number;
  byKind: Record<ForecastItem["kind"], number>;
  items: ForecastItem[];
};

/** Weeks of 7 days from today: money in, money out, and the running balance (one currency). */
export function weekly(
  f: Forecast,
  currency: string,
  opts: { tentative: boolean; weeks?: number },
): Week[] {
  const n = opts.weeks ?? 12;
  let bal = Number(f.opening[currency] ?? 0);
  const out: Week[] = [];
  for (let i = 0; i < n; i++) {
    const start = addDays(f.today, i * 7);
    const end = addDays(start, 6);
    const items = f.items.filter(
      (x) =>
        x.currency === currency &&
        x.date >= start &&
        x.date <= end &&
        (opts.tentative || !x.tentative),
    );
    const byKind = { customer: 0, supplier: 0, request: 0, expense: 0, cheque: 0 };
    let inflow = 0;
    let outflow = 0;
    for (const x of items) {
      byKind[x.kind] = r2(byKind[x.kind] + x.amount);
      if (x.amount >= 0) inflow += x.amount;
      else outflow += -x.amount;
    }
    bal = r2(bal + inflow - outflow);
    out.push({
      start,
      end,
      inflow: r2(inflow),
      outflow: r2(outflow),
      net: r2(inflow - outflow),
      closing: bal,
      byKind,
      items,
    });
  }
  return out;
}

/** Our cheques to suppliers as the forecast needs them (a structural slice of `SupplierCheque`). */
export type ForecastCheque = {
  id: string;
  kind: "own" | "endorsed";
  status: string;
  party: string;
  reservation_id: string | null;
  currency: string;
  amount: number;
  due_date: string;
  cheque_no: string;
  account: string | null;
  customer: string | null;
};

/** Take `amount` off the matching items (earliest first) — never below zero, never flipping the sign.
 *  Returns what could not be taken (those dues fall after the horizon, in «beyond»). */
function shave(items: ForecastItem[], match: (x: ForecastItem) => boolean, amount: number) {
  let left = amount;
  for (const x of items) {
    if (left <= 0.004) break;
    if (!match(x)) continue;
    const size = Math.abs(x.amount);
    const take = Math.min(size, left);
    x.amount = r2(Math.sign(x.amount) * (size - take));
    left = r2(left - take);
  }
  return left;
}

/**
 * The forecast with our cheques to suppliers (owner 2026-12-01, «توقع الكاش بيحسب شيكاتنا»). The server's
 * forecast keeps each supplier's dues on his payment schedule until a cheque CLEARS; a cheque already written moves
 * that money to the cheque's own date:
 * - our own cheque (pending the GM or with the supplier) → one outflow on its date (today when the date passed),
 *   and the same amount off that supplier's scheduled dues (the booking's first, else his name's, earliest first);
 * - a customer's cheque endorsed to a supplier → no money leaves our bank: off the supplier's dues AND off that
 *   customer's expected money (it goes to the supplier, not to us).
 * Bounced, cleared, cancelled and rejected cheques change nothing. Items left at 0 are dropped.
 */
export function withSupplierCheques(f: Forecast, cheques: readonly ForecastCheque[]): Forecast {
  const items = f.items.map((x) => ({ ...x }));
  const added: ForecastItem[] = [];
  const beyond = { ...f.beyond };
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
  for (const c of cheques) {
    if (c.status !== "pending" && c.status !== "issued") continue;
    const supplier = (x: ForecastItem) =>
      x.kind === "supplier" &&
      x.currency === c.currency &&
      (c.reservation_id ? x.id === c.reservation_id : x.label === c.party);
    // dues the cheque pays that fall after the horizon are in «beyond» (outflows are negative there)
    const supLeft = shave(sorted, supplier, c.amount);
    if (supLeft > 0 && (beyond[c.currency] ?? 0) < 0)
      beyond[c.currency] = r2(Math.min(0, (beyond[c.currency] ?? 0) + supLeft));
    if (c.kind === "endorsed") {
      // matched by the customer's name (the forecast items carry no party id)
      shave(
        sorted,
        (x) =>
          x.kind === "customer" &&
          x.currency === c.currency &&
          !!c.customer &&
          x.label === c.customer,
        c.amount,
      );
      continue;
    }
    const date = c.due_date < f.today ? f.today : c.due_date;
    if (date > f.horizon) {
      beyond[c.currency] = r2((beyond[c.currency] ?? 0) - c.amount);
      continue;
    }
    added.push({
      date,
      kind: "cheque",
      amount: -c.amount,
      currency: c.currency,
      ref: c.cheque_no,
      label: `${c.party}${c.account ? ` — ${c.account}` : ""}${c.status === "pending" ? " (مستني المدير)" : ""}`,
      late: false,
      promised: false,
      id: c.id,
    });
  }
  const all = [...items.filter((x) => Math.abs(x.amount) > 0.004), ...added].sort(
    (a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind),
  );
  return { ...f, items: all, beyond };
}

/** First week the balance goes below zero (or null). */
export function firstShortfall(weeks: readonly Week[]): Week | null {
  return weeks.find((w) => w.closing < 0) ?? null;
}

/**
 * A booking still waiting for the hotel's / supplier's confirmation after its start day (owner 2026-11-29):
 * either someone forgot to mark it confirmed, or the guest never went — it needs a look, not collection.
 */
export function overdueUnconfirmed(
  status: string | null | undefined,
  start: string | null | undefined,
  today: string,
): boolean {
  return status === "pending_confirmation" && !!start && start < today;
}
