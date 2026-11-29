// «الإلغاء» (owner 2026-11-18): the booking team cancels at once; the money waits here for finance / the GM, who
// may change both fees, then keep the customer's money as his balance or open a refund transfer request.

export type CancelWay = "balance" | "refund";

export type Cancellation = {
  reservation_id: string;
  ref: string;
  status: "pending" | "done";
  currency: string;
  customer_id: string | null;
  customer: string | null;
  title: string;
  kind: "hotel" | "service";
  supplier_id: string | null;
  supplier: string | null;
  start: string | null;
  /** booking price / cost before the cancellation (cost only for cost viewers) */
  sell: number;
  cost: number | null;
  /** what the customer had paid / what we had paid the supplier when it was cancelled */
  paid: number;
  supplier_paid: number | null;
  proposed_customer_fee: number;
  proposed_supplier_fee: number;
  /** the fees as they stand now */
  customer_fee: number;
  supplier_fee: number;
  /** customer money still kept on the booking */
  kept: number;
  /** the customer's confirmed balance now (the cancelled money is in it) */
  balance: number;
  open_withdrawal: string | null;
  reason: string;
  at: string;
  by: string | null;
  way: CancelWay | null;
  refund_amount: number | null;
  note: string;
  request_ref: string | null;
  decided_at: string | null;
  decided_by: string | null;
};

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v));
const numOrNull = (v: unknown) => (v == null || v === "" ? null : Number(v));

export function readCancellation(raw: Record<string, unknown>): Cancellation {
  const x = raw as { [K in keyof Cancellation]?: unknown };
  return {
    ...(raw as unknown as Cancellation),
    sell: num(x.sell),
    cost: numOrNull(x.cost),
    paid: num(x.paid),
    supplier_paid: numOrNull(x.supplier_paid),
    proposed_customer_fee: num(x.proposed_customer_fee),
    proposed_supplier_fee: num(x.proposed_supplier_fee),
    customer_fee: num(x.customer_fee),
    supplier_fee: num(x.supplier_fee),
    kept: num(x.kept),
    balance: num(x.balance),
    refund_amount: numOrNull(x.refund_amount),
  };
}

/** A fee typed by the user: digits (Arabic too), commas allowed, zero allowed; null = not a number. */
export function parseFee(value: string): number | null {
  const v = value
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, ".")
    .replace(/,|٬/g, "");
  if (v === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return Number(v);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What the chosen fees mean for the customer: money that comes back to him (paid − fee) or that he still owes
 * (fee − paid), and the refund that may be asked for (what comes back, capped by his balance once it is back).
 */
export function settleMath(c: Pick<Cancellation, "paid" | "kept" | "balance">, fee: number) {
  const back = r2(Math.max(0, c.paid - fee));
  const owes = r2(Math.max(0, fee - c.paid));
  // the balance shown includes what is already back (paid − kept); a new fee moves the difference
  const balanceAfter = r2(Math.max(0, c.balance + c.kept - fee));
  const maxRefund = r2(Math.min(back, balanceAfter));
  return { back, owes, balanceAfter, maxRefund };
}

export type SettleForm = {
  cfee: string;
  sfee: string;
  way: CancelWay | "";
  refund: string;
  source: "bank" | "cashbox";
  cashbox: string;
  payeeName: string;
  payeeBank: string;
  payeeAccount: string;
  note: string;
};

export function startForm(c: Cancellation): SettleForm {
  const back = Math.max(0, c.paid - c.customer_fee);
  return {
    cfee: String(c.customer_fee),
    sfee: String(c.supplier_fee),
    way: back > 0 ? "" : "balance",
    refund: back > 0 ? String(r2(back)) : "",
    source: "bank",
    cashbox: "",
    payeeName: "",
    payeeBank: "",
    payeeAccount: "",
    note: "",
  };
}

/** First problem with the form (Arabic), or null. `hasSavedAccount` = the customer has a saved payout account. */
export function settleProblem(
  c: Cancellation,
  f: SettleForm,
  hasSavedAccount: boolean,
): string | null {
  const cf = parseFee(f.cfee);
  const sf = parseFee(f.sfee);
  if (cf === null || sf === null) return "اكتب المبالغ بالأرقام (صفر لو مفيش)";
  if (cf > c.sell) return `غرامة العميل أكبر من سعر الحجز (${c.sell})`;
  if (c.cost !== null && sf > c.cost) return `اللي هياخده المورد أكبر من تكلفة الحجز (${c.cost})`;
  if (!f.way) return "اختار فلوس العميل هتعمل إيه";
  if (f.way === "refund") {
    const amt = parseFee(f.refund);
    if (amt === null || amt <= 0) return "اكتب المبلغ اللي هيرجع للعميل";
    const { maxRefund } = settleMath(c, cf);
    if (amt > maxRefund + 0.001) return `أقصى مبلغ يرجع للعميل ${maxRefund}`;
    if (c.open_withdrawal) return `فيه طلب سحب مفتوح للعميل ده (${c.open_withdrawal})`;
    if (f.source === "cashbox" && !f.cashbox) return "اختار الخزينة";
    if (f.source === "bank" && !hasSavedAccount && !f.payeeAccount.trim())
      return "اكتب رقم حساب أو محفظة العميل";
  }
  return null;
}

export function settlePayload(f: SettleForm) {
  const refund =
    f.way === "refund"
      ? {
          amount: parseFee(f.refund) ?? 0,
          source_kind: f.source,
          source_account: f.source === "cashbox" ? f.cashbox : "",
          payee_name: f.payeeName.trim(),
          payee_bank: f.payeeBank.trim(),
          payee_account: f.payeeAccount.trim(),
        }
      : {};
  return {
    customerFee: parseFee(f.cfee) ?? 0,
    supplierFee: parseFee(f.sfee) ?? 0,
    way: f.way as CancelWay,
    refund,
    note: f.note.trim(),
  };
}

/** finance's decision on money back from a paid booking that went down (owner 2026-11-29) */
export type OverpaidForm = {
  way: "" | "balance" | "refund";
  refund: string;
  source: "bank" | "cashbox";
  cashbox: string;
  payeeName: string;
  payeeBank: string;
  payeeAccount: string;
  note: string;
};

export function overpaidProblem(
  o: { amount: number; open_withdrawal: string | null },
  f: OverpaidForm,
  hasPayee: boolean,
): string {
  if (!f.way) return "اختار الفلوس دي تفضل رصيد ولا ترجع للعميل";
  if (f.way === "balance") return "";
  const amt = parseFee(f.refund);
  if (amt === null || amt <= 0) return "اكتب المبلغ اللي يرجع";
  if (amt > o.amount + 0.005) return "المبلغ أكبر من اللي رجع للعميل من التعديل";
  if (o.open_withdrawal) return `فيه طلب سحب مفتوح للعميل (${o.open_withdrawal})`;
  if (f.source === "cashbox" && !f.cashbox) return "اختار الخزينة";
  if (f.source === "bank" && !hasPayee && !f.payeeAccount.trim())
    return "اكتب حساب العميل اللي هيتحوّل عليه";
  return "";
}

export function overpaidRefund(f: OverpaidForm): Record<string, unknown> {
  if (f.way !== "refund") return {};
  return {
    amount: parseFee(f.refund) ?? 0,
    source_kind: f.source,
    source_account: f.source === "cashbox" ? f.cashbox : "",
    payee_name: f.payeeName.trim(),
    payee_bank: f.payeeBank.trim(),
    payee_account: f.payeeAccount.trim(),
  };
}
