// The GM's «خصم» / «إضافة» on a customer's / supplier's whole account, and the net profit after them.
export type DiscountSide = "customer" | "supplier";
export type PartyDiscount = {
  id: string;
  side: DiscountSide;
  currency: string;
  amount: number;
  reason: string;
  ref: string;
  items: { ref: string; amount: number; reservation_id: string }[];
  created_at: string;
  by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
};
/** «إضافة»: the customer owes us more / we owe the supplier more, on the whole account. */
export type PartyAddition = {
  id: string;
  side: DiscountSide;
  currency: string;
  amount: number;
  reason: string;
  created_at: string;
  by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
};
export type PartyDiscounts = {
  can_add: boolean;
  items: PartyDiscount[];
  additions: PartyAddition[];
  owed: { side: DiscountSide; currency: string; owed: number }[];
};

export function readDiscounts(raw: unknown): PartyDiscounts {
  const o = (raw ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const base = (x: Record<string, unknown>) => ({
    id: String(x["id"]),
    side: (x["side"] === "supplier" ? "supplier" : "customer") as DiscountSide,
    currency: String(x["currency"] ?? "EGP"),
    amount: Number(x["amount"]) || 0,
    reason: String(x["reason"] ?? ""),
    created_at: String(x["created_at"] ?? ""),
    by: str(x["by"]),
    cancelled_at: str(x["cancelled_at"]),
    cancel_reason: str(x["cancel_reason"]),
    cancelled_by: str(x["cancelled_by"]),
  });
  return {
    can_add: o["can_add"] === true,
    items: arr(o["items"]).map((x) => ({
      ...base(x),
      ref: String(x["ref"] ?? ""),
      items: arr(x["items"]).map((i) => ({
        ref: String(i["ref"] ?? ""),
        amount: Number(i["amount"]) || 0,
        reservation_id: String(i["reservation_id"] ?? ""),
      })),
    })),
    additions: arr(o["additions"]).map(base),
    owed: arr(o["owed"]).map((x) => ({
      side: x["side"] === "supplier" ? "supplier" : "customer",
      currency: String(x["currency"] ?? "EGP"),
      owed: Number(x["owed"]) || 0,
    })),
  };
}

function totals(list: readonly PartyAddition[] | undefined, side: DiscountSide) {
  const out: Record<string, number> = {};
  for (const x of list ?? [])
    if (x.side === side && !x.cancelled_at)
      out[x.currency] = Math.round(((out[x.currency] ?? 0) + x.amount) * 100) / 100;
  return out;
}
/** Discounts given (not cancelled), per currency, on one side. */
export const discountTotals = (d: PartyDiscounts | undefined, side: DiscountSide) =>
  totals(d?.items, side);
/** Additions (not cancelled), per currency, on one side. */
export const additionTotals = (d: PartyDiscounts | undefined, side: DiscountSide) =>
  totals(d?.additions, side);

/**
 * Net profit with this party per currency: the bookings' profit (sell − suppliers' cost), less what the GM forgave
 * a customer, plus what a supplier took off our bill, less what the GM added to a supplier's bill. (A customer's
 * additions are already in the profit the server sends.)
 */
export function netProfit(
  money: readonly { currency: string; profit: number | string | null | undefined }[],
  d: PartyDiscounts | undefined,
  side: DiscountSide,
) {
  const disc = discountTotals(d, side);
  const add = side === "supplier" ? additionTotals(d, side) : {};
  const sign = side === "customer" ? -1 : 1;
  const cur = new Set([...money.map((m) => m.currency), ...Object.keys(disc), ...Object.keys(add)]);
  return [...cur].map((c) => {
    const p = money
      .filter((m) => m.currency === c)
      .reduce((s, m) => s + (Number(m.profit) || 0), 0);
    return {
      currency: c,
      v: Math.round((p + sign * (disc[c] ?? 0) - (add[c] ?? 0)) * 100) / 100,
    };
  });
}

/** What may still be discounted (the open dues) in a currency; 0 when nothing is owed. */
export function maxDiscount(d: PartyDiscounts | undefined, side: DiscountSide, currency: string) {
  return d?.owed.find((o) => o.side === side && o.currency === currency)?.owed ?? 0;
}
