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
