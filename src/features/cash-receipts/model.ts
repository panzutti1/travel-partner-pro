// «إيصال استلام نقدية»: money that came into a cashbox, as the receipt the customer gets.
export type CashReceipt = {
  id: string;
  ref: string;
  kind: "receipt" | "other_income";
  date: string;
  amount: number;
  currency: string;
  status: "posted" | "reversed";
  account: string;
  method: string;
  payer: string;
  /** who received the cash at our side (typed with the payment), else the employee who recorded it */
  receiver: string | null;
  customer: { id: string; name: string; code: string; phone: string | null } | null;
  by: string | null;
  notes: string;
  check: "pending" | "confirmed" | "rejected" | null;
  bookings: { reservation_id: string; ref: string; title: string; amount: number }[];
};

export function readReceipts(raw: unknown): CashReceipt[] {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return arr(raw).map((x) => {
    const c = x["customer"] as Record<string, unknown> | null;
    return {
      id: String(x["id"]),
      ref: String(x["ref"] ?? ""),
      kind: x["kind"] === "other_income" ? "other_income" : "receipt",
      date: String(x["date"] ?? ""),
      amount: Number(x["amount"]) || 0,
      currency: String(x["currency"] ?? "EGP"),
      status: x["status"] === "reversed" ? "reversed" : "posted",
      account: String(x["account"] ?? ""),
      method: String(x["method"] ?? ""),
      payer: String(x["payer"] ?? ""),
      receiver: typeof x["receiver"] === "string" && x["receiver"] ? x["receiver"] : null,
      customer: c
        ? {
            id: String(c["id"]),
            name: String(c["name"] ?? ""),
            code: String(c["code"] ?? ""),
            phone: typeof c["phone"] === "string" ? c["phone"] : null,
          }
        : null,
      by: typeof x["by"] === "string" ? x["by"] : null,
      notes: String(x["notes"] ?? ""),
      check:
        x["check"] === "pending" || x["check"] === "confirmed" || x["check"] === "rejected"
          ? x["check"]
          : null,
      bookings: arr(x["bookings"]).map((b) => ({
        reservation_id: String(b["reservation_id"] ?? ""),
        ref: String(b["ref"] ?? ""),
        title: String(b["title"] ?? ""),
        amount: Number(b["amount"]) || 0,
      })),
    };
  });
}

/** «عن حجز رقم R26-00558 — فندق توليب الجلالة» / several bookings / other income. */
export function receiptFor(r: CashReceipt): string {
  if (!r.bookings.length)
    return r.notes || (r.kind === "other_income" ? "إيراد" : "دفعة على الحساب");
  return r.bookings.map((b) => `حجز رقم ${b.ref}${b.title ? ` — ${b.title}` : ""}`).join("، و");
}

export function filterReceipts(list: readonly CashReceipt[], q: string, account: string) {
  const t = q.trim().toLowerCase();
  return list.filter(
    (r) =>
      (!account || r.account === account) &&
      (!t ||
        [r.ref, r.payer, r.customer?.name, r.customer?.phone, r.by, ...r.bookings.map((b) => b.ref)]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(t))),
  );
}

export function receiptTotals(list: readonly CashReceipt[]) {
  const out: Record<string, number> = {};
  for (const r of list)
    if (r.status === "posted")
      out[r.currency] = Math.round(((out[r.currency] ?? 0) + r.amount) * 100) / 100;
  return out;
}

// ---------------------------------------------------------------- the page (owner's redesign 2026-12-05)

export type ReceiptFilters = {
  account: string;
  ref: string;
  payer: string;
  kind: "" | "receipt" | "other_income";
  by: string;
};
export const NO_FILTERS: ReceiptFilters = { account: "", ref: "", payer: "", kind: "", by: "" };

/** the employee shown for a receipt: who received the cash, else who recorded it */
export const receiptEmployee = (r: CashReceipt) => r.receiver ?? r.by ?? "";

const fold = (s: string | null | undefined) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();

export function applyFilters(list: readonly CashReceipt[], f: ReceiptFilters) {
  const ref = fold(f.ref);
  const payer = fold(f.payer);
  return list.filter(
    (r) =>
      (!f.account || r.account === f.account) &&
      (!f.kind || r.kind === f.kind) &&
      (!f.by || receiptEmployee(r) === f.by) &&
      (!ref || [r.ref, ...r.bookings.map((b) => b.ref)].some((v) => fold(v).includes(ref))) &&
      (!payer ||
        [r.payer, r.customer?.name, r.customer?.phone, r.customer?.code].some((v) =>
          fold(v).includes(payer),
        )),
  );
}

export const activeFilters = (f: ReceiptFilters) =>
  Object.values(f).filter((v) => String(v).trim() !== "").length;

/** the window of the same length just before [from, to] (days, inclusive) */
export function prevWindow(from: string, to: string): { from: string; to: string } | null {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  const day = 86_400_000;
  const len = Math.round((b - a) / day) + 1;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(a - len * day), to: iso(a - day) };
}

export type ReceiptKpis = {
  /** posted receipts only (a cancelled one counts nowhere), per currency */
  total: Record<string, number>;
  count: number;
  avg: Record<string, number>;
  /** posted, per currency, in the treasury picked (or all when none) */
  account: Record<string, number>;
  cancelled: number;
};
export function receiptKpis(list: readonly CashReceipt[]): ReceiptKpis {
  const live = list.filter((r) => r.status === "posted");
  const total = receiptTotals(live);
  const counts: Record<string, number> = {};
  for (const r of live) counts[r.currency] = (counts[r.currency] ?? 0) + 1;
  const avg: Record<string, number> = {};
  for (const [c, v] of Object.entries(total)) avg[c] = Math.round((v / counts[c]!) * 100) / 100;
  return { total, count: live.length, avg, account: total, cancelled: list.length - live.length };
}

/** change in percent vs the previous window; null when there is nothing to compare with */
export function changePct(now: number, before: number | undefined): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

export type ReceiptSort = { key: "date" | "amount" | "ref"; dir: "asc" | "desc" };
export function sortReceipts(list: readonly CashReceipt[], s: ReceiptSort) {
  const k = s.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const d =
      s.key === "amount"
        ? a.amount - b.amount
        : s.key === "ref"
          ? a.ref.localeCompare(b.ref, "en", { numeric: true })
          : a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, "en", { numeric: true });
    return d * k;
  });
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export function pageOfList<T>(list: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(Math.max(1, page), pages);
  return { rows: list.slice((at - 1) * size, at * size), page: at, pages, start: (at - 1) * size };
}

/** the receipt's state as the drawer shows it */
export function receiptState(r: CashReceipt): { label: string; tone: "ok" | "wait" | "bad" } {
  if (r.status === "reversed") return { label: "ملغي", tone: "bad" };
  if (r.check === "pending") return { label: "مستني تأكيد الخزنة", tone: "wait" };
  return { label: "معتمد", tone: "ok" };
}

export const KIND_LABEL: Record<CashReceipt["kind"], string> = {
  receipt: "من عميل",
  other_income: "إيراد تاني",
};
