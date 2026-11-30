// Pure helpers of «الشيكات»: words, the quick split of a set of cheques, what still covers a debt.
import type { Cheque, ChequeAlert, ChequeStatus, Decision } from "./api";

export const STATUS_LABEL: Record<ChequeStatus, string> = {
  registered: "مستني تأكيد الحسابات",
  in_hand: "في الحافظة",
  deposited: "اتودع البنك",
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
  s === "registered" || s === "in_hand" || s === "deposited" || s === "bounced" || s === "legal";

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
