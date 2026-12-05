// «إيصال صرف نقدية»: money that left a cashbox (supplier payment, expense / salary, customer refund), as the voucher the payee signs.
export type CashPayment = {
  id: string;
  ref: string;
  kind: "supplier_payment" | "expense" | "customer_refund";
  date: string;
  amount: number;
  currency: string;
  status: "posted" | "reversed";
  account: string;
  method: string;
  /** who we paid: the supplier / customer, else the name typed with the expense */
  payee: string;
  party: { id: string; name: string; code: string; phone: string | null } | null;
  /** the employee who recorded it */
  by: string | null;
  notes: string;
  bookings: { reservation_id: string; ref: string; title: string; amount: number }[];
};

export const PAYMENT_KIND: Record<CashPayment["kind"], string> = {
  supplier_payment: "دفعة لمورد",
  expense: "مصروف",
  customer_refund: "استرداد لعميل",
};

export function readPayments(raw: unknown): CashPayment[] {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return arr(raw).map((x) => {
    const c = x["party"] as Record<string, unknown> | null;
    return {
      id: String(x["id"]),
      ref: String(x["ref"] ?? ""),
      kind:
        x["kind"] === "expense" || x["kind"] === "customer_refund" ? x["kind"] : "supplier_payment",
      date: String(x["date"] ?? ""),
      amount: Number(x["amount"]) || 0,
      currency: String(x["currency"] ?? "EGP"),
      status: x["status"] === "reversed" ? "reversed" : "posted",
      account: String(x["account"] ?? ""),
      method: String(x["method"] ?? ""),
      payee: String(x["payee"] ?? ""),
      party: c
        ? {
            id: String(c["id"]),
            name: String(c["name"] ?? ""),
            code: String(c["code"] ?? ""),
            phone: typeof c["phone"] === "string" ? c["phone"] : null,
          }
        : null,
      by: typeof x["by"] === "string" ? x["by"] : null,
      notes: String(x["notes"] ?? ""),
      bookings: arr(x["bookings"]).map((b) => ({
        reservation_id: String(b["reservation_id"] ?? ""),
        ref: String(b["ref"] ?? ""),
        title: String(b["title"] ?? ""),
        amount: Number(b["amount"]) || 0,
      })),
    };
  });
}

/** «عن حجز رقم R26-00558 — فندق توليب» / the typed note / the kind. */
export function paymentFor(p: CashPayment): string {
  if (!p.bookings.length) return p.notes || PAYMENT_KIND[p.kind];
  return p.bookings.map((b) => `حجز رقم ${b.ref}${b.title ? ` — ${b.title}` : ""}`).join("، و");
}

export function filterPayments(list: readonly CashPayment[], q: string, account: string) {
  const t = q.trim().toLowerCase();
  return list.filter(
    (p) =>
      (!account || p.account === account) &&
      (!t ||
        [p.ref, p.payee, p.party?.phone, p.by, p.notes, ...p.bookings.map((b) => b.ref)]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(t))),
  );
}

export function paymentTotals(list: readonly CashPayment[]) {
  const out: Record<string, number> = {};
  for (const p of list)
    if (p.status === "posted")
      out[p.currency] = Math.round(((out[p.currency] ?? 0) + p.amount) * 100) / 100;
  return out;
}

// ---------------------------------------------------------------- the page (owner 2026-12-05: same look as «إيصالات استلام نقدية»)

export type PaymentFilters = {
  account: string;
  ref: string;
  payee: string;
  kind: "" | CashPayment["kind"];
  by: string;
};
export const NO_PAYMENT_FILTERS: PaymentFilters = {
  account: "",
  ref: "",
  payee: "",
  kind: "",
  by: "",
};

const fold = (s: string | null | undefined) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();

export function applyPaymentFilters(list: readonly CashPayment[], f: PaymentFilters) {
  const ref = fold(f.ref);
  const payee = fold(f.payee);
  return list.filter(
    (p) =>
      (!f.account || p.account === f.account) &&
      (!f.kind || p.kind === f.kind) &&
      (!f.by || (p.by ?? "") === f.by) &&
      (!ref || [p.ref, ...p.bookings.map((b) => b.ref)].some((v) => fold(v).includes(ref))) &&
      (!payee ||
        [p.payee, p.party?.name, p.party?.phone, p.party?.code, p.notes].some((v) =>
          fold(v).includes(payee),
        )),
  );
}

export const activePaymentFilters = (f: PaymentFilters) =>
  Object.values(f).filter((v) => String(v).trim() !== "").length;

export type PaymentKpis = {
  /** posted only (a cancelled one counts nowhere), per currency */
  total: Record<string, number>;
  count: number;
  avg: Record<string, number>;
  cancelled: number;
};
export function paymentKpis(list: readonly CashPayment[]): PaymentKpis {
  const live = list.filter((p) => p.status === "posted");
  const total = paymentTotals(live);
  const counts: Record<string, number> = {};
  for (const p of live) counts[p.currency] = (counts[p.currency] ?? 0) + 1;
  const avg: Record<string, number> = {};
  for (const [c, v] of Object.entries(total)) avg[c] = Math.round((v / counts[c]!) * 100) / 100;
  return { total, count: live.length, avg, cancelled: list.length - live.length };
}

export type PaymentSort = { key: "date" | "amount" | "ref"; dir: "asc" | "desc" };
export function sortPayments(list: readonly CashPayment[], s: PaymentSort) {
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

export function paymentState(p: CashPayment): { label: string; tone: "ok" | "bad" } {
  return p.status === "reversed" ? { label: "ملغي", tone: "bad" } : { label: "معتمد", tone: "ok" };
}
