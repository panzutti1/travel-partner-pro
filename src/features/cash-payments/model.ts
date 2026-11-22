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
