// Pure helpers of «الشيكات»: words, the quick split of a set of cheques, what still covers a debt.
import type { Cheque, ChequeAlert, ChequeStatus, Decision } from "./api";
import type { ChequeBook, SupplierChequeStatus } from "./supplier-api";

export const STATUS_LABEL: Record<ChequeStatus, string> = {
  registered: "مستني تأكيد الحسابات",
  in_hand: "في الحافظة",
  deposited: "اتودع البنك",
  endorsed: "مظهّر لمورد",
  cleared: "اتصرف",
  bounced: "ارتد",
  legal: "إجراء قانوني",
  returned: "اترجع للعميل",
  cancelled: "اتلغى",
};
export const STATUS_TONE: Record<ChequeStatus, "info" | "warn" | "good" | "bad" | "muted"> = {
  registered: "warn",
  in_hand: "info",
  deposited: "info",
  endorsed: "info",
  cleared: "good",
  bounced: "bad",
  legal: "bad",
  returned: "muted",
  cancelled: "muted",
};
export const ALERT_LABEL: Record<ChequeAlert, string> = {
  to_confirm: "الحسابات تأكد الاستلام",
  bounced: "ارتد — مستني قرار المدير",
  early_pending: "طلب إيداع بدري عند المدير",
  expiring: "قرّب يعدّي 6 شهور",
  deposit_now: "ميعاده جه — اودعه",
  deposit_soon: "ميعاده قرّب",
  not_cleared: "متودع ولسه ما اتصرفش",
};
export const DECISION_LABEL: Record<Decision, string> = {
  redeposit: "يتودع تاني",
  replace: "شيك بديل من العميل",
  cash: "العميل يدفع كاش / تحويل",
  legal: "إجراء قانوني",
};

/** Still covering the debt: not cleared, not given back, not cancelled. */
export const alive = (s: ChequeStatus) =>
  s === "registered" ||
  s === "in_hand" ||
  s === "deposited" ||
  s === "endorsed" ||
  s === "bounced" ||
  s === "legal";

/** Per currency: what live cheques cover, and (apart, not covering) what bounced. */
export function covered(list: readonly Cheque[]) {
  const out = new Map<
    string,
    { amount: number; count: number; bounced: number; next: Cheque | null }
  >();
  for (const c of list) {
    if (!alive(c.status)) continue;
    const x = out.get(c.currency) ?? { amount: 0, count: 0, bounced: 0, next: null };
    // a bounced cheque (or one in legal action) no longer covers the debt — shown apart (owner 2026-11-30)
    if (c.status === "bounced" || c.status === "legal") x.bounced = r2(x.bounced + c.amount);
    else {
      x.amount = r2(x.amount + c.amount);
      x.count += 1;
    }
    if (
      (c.status === "in_hand" || c.status === "registered") &&
      (!x.next || c.due_date < x.next.due_date)
    )
      x.next = c;
    out.set(c.currency, x);
  }
  return [...out.entries()].map(([currency, v]) => ({ currency, ...v }));
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}

export type Row = {
  key: string;
  no: string;
  bank: string;
  drawer: string;
  amount: string;
  date: string;
  crossed: boolean;
  file: File | null;
};

/** «وزّعهم»: n cheques of `total` a month apart from `first`; numbers follow on from the first one when it is a number. */
export function splitCheques(
  total: number,
  n: number,
  first: string,
  base: Pick<Row, "bank" | "drawer" | "no" | "crossed">,
): Row[] {
  const k = Math.max(1, Math.min(36, Math.floor(n)));
  const each = Math.floor((total / k) * 100) / 100;
  const start = /^\d+$/.test(base.no.trim()) ? Number(base.no.trim()) : null;
  return Array.from({ length: k }, (_, i) => ({
    key: `r${i}-${Math.random().toString(36).slice(2, 7)}`,
    no:
      start === null
        ? i === 0
          ? base.no
          : ""
        : String(start + i).padStart(base.no.trim().length, "0"),
    bank: base.bank,
    drawer: base.drawer,
    amount: String(i === k - 1 ? r2(total - each * (k - 1)) : each),
    date: addMonths(first, i),
    crossed: base.crossed,
    file: null,
  }));
}

export function rowsProblem(rows: readonly Row[], today: string): string | null {
  if (rows.length === 0) return "ضيف شيك واحد على الأقل";
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    if (!r.no.trim()) return `اكتب رقم الشيك ${n}`;
    if (!r.bank.trim()) return `اكتب بنك الشيك ${n}`;
    if (!(Number(r.amount) > 0)) return `اكتب مبلغ الشيك ${n}`;
    if (!r.date) return `اكتب تاريخ الشيك ${n}`;
    if (r.date < addDays(today, -180)) return `الشيك ${n} عدّى على تاريخه أكتر من 6 شهور`;
    const k = `${r.bank.trim().toLowerCase()}|${r.no.trim()}`;
    if (seen.has(k)) return `الشيك ${n} متكرر (نفس الرقم ونفس البنك)`;
    seen.add(k);
  }
  return null;
}

export const rowsTotal = (rows: readonly Row[]) =>
  r2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));

export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ the receipt of one batch
export type BatchReceipt = {
  number: string;
  date: string | null;
  party: string;
  booking: string | null;
  currency: string;
  total: number;
  cheques: Cheque[];
};

/** Every cheque finance confirmed with that batch (cancelled = never received), by date. */
export function batchReceipt(list: readonly Cheque[], batch: string): BatchReceipt | null {
  const cs = list
    .filter((c) => c.batch_id === batch && c.status !== "cancelled" && c.status !== "registered")
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.ref.localeCompare(b.ref));
  const first = cs[0];
  if (!first) return null;
  const refs = [...cs].sort((a, b) => a.ref.localeCompare(b.ref));
  return {
    number: refs.length > 1 ? `${refs[0]!.ref}-${refs.length}` : refs[0]!.ref,
    date: first.batch_at,
    party: first.party,
    booking: first.booking,
    currency: first.currency,
    total: r2(cs.reduce((s, c) => s + c.amount, 0)),
    cheques: cs,
  };
}

// ------------------------------------------------------------------ what is coming (in hand / deposited)
/** Cheques still to be cashed: in hand or at the bank. */
export const coming = (c: Cheque) => c.status === "in_hand" || c.status === "deposited";

export type AgingKey = "late" | "w1" | "m1" | "m2" | "m3" | "later";
export const AGING: { key: AgingKey; label: string }[] = [
  { key: "late", label: "ميعادها جه / فات" },
  { key: "w1", label: "خلال 7 أيام" },
  { key: "m1", label: "8 – 30 يوم" },
  { key: "m2", label: "31 – 60 يوم" },
  { key: "m3", label: "61 – 90 يوم" },
  { key: "later", label: "بعد 90 يوم" },
];
export function agingKey(days: number): AgingKey {
  if (days <= 0) return "late";
  if (days <= 7) return "w1";
  if (days <= 30) return "m1";
  if (days <= 60) return "m2";
  if (days <= 90) return "m3";
  return "later";
}

/** Per currency: what is coming in each period (deposited cheques count as «due» already: the bank has them). */
export function aging(list: readonly Cheque[]) {
  const out = new Map<string, Record<AgingKey, { amount: number; count: number }>>();
  for (const c of list) {
    if (!coming(c)) continue;
    const row =
      out.get(c.currency) ??
      (Object.fromEntries(AGING.map((a) => [a.key, { amount: 0, count: 0 }])) as Record<
        AgingKey,
        { amount: number; count: number }
      >);
    const k = c.status === "deposited" ? "late" : agingKey(c.days);
    row[k] = { amount: r2(row[k].amount + c.amount), count: row[k].count + 1 };
    out.set(c.currency, row);
  }
  return [...out.entries()].map(([currency, buckets]) => ({ currency, buckets }));
}

/** The month grid of a calendar: weeks (Saturday first, as in Egypt) of ISO dates, null outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // JS: 0 = Sunday … 6 = Saturday; Saturday-first offset
  const lead = (first.getUTCDay() + 1) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const shiftMonth = (month: string, n: number) => addMonths(`${month}-01`, n).slice(0, 7);

/** Cheques by due date (in hand / deposited / registered — what the calendar shows). */
export function byDay(list: readonly Cheque[]) {
  const m = new Map<string, Cheque[]>();
  for (const c of list) {
    if (!(coming(c) || c.status === "registered")) continue;
    const a = m.get(c.due_date) ?? [];
    a.push(c);
    m.set(c.due_date, a);
  }
  return m;
}

/** Per customer and currency (the collections page): what live cheques cover, what bounced. */
export function coverByParty(list: readonly Cheque[]) {
  const m = new Map<string, { amount: number; count: number; bounced: number }>();
  for (const c of list) {
    if (!alive(c.status)) continue;
    const k = `${c.party_id}|${c.currency}`;
    const x = m.get(k) ?? { amount: 0, count: 0, bounced: 0 };
    if (c.status === "bounced" || c.status === "legal") x.bounced = r2(x.bounced + c.amount);
    else {
      x.amount = r2(x.amount + c.amount);
      x.count += 1;
    }
    m.set(k, x);
  }
  return m;
}

/** Cheques of this customer in this currency still to cash, or bounced (oldest date first). */
export function statementCheques(list: readonly Cheque[], currency: string) {
  return list
    .filter(
      (c) =>
        c.currency === currency &&
        (c.status === "in_hand" ||
          c.status === "deposited" ||
          c.status === "endorsed" ||
          c.status === "bounced" ||
          c.status === "legal"),
    )
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.ref.localeCompare(b.ref));
}


// ------------------------------------------------------------------ phase 2: our cheques to suppliers
export const SCQ_STATUS_LABEL: Record<SupplierChequeStatus, string> = {
  pending: "مستني المدير العام",
  issued: "مع المورد",
  cleared: "اتصرف",
  bounced: "ارتد",
  cancelled: "اتلغى",
  rejected: "اترفض",
};
export const SCQ_STATUS_TONE: Record<SupplierChequeStatus, "info" | "warn" | "good" | "bad" | "muted"> = {
  pending: "warn",
  issued: "info",
  cleared: "good",
  bounced: "bad",
  cancelled: "muted",
  rejected: "muted",
};
/** What the book's account can still pay: its confirmed balance less our cheques not cleared yet. */
export const bookRoom = (b: Pick<ChequeBook, "balance" | "outstanding">) => r2(b.balance - b.outstanding);
