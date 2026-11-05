// Phase 4 finance: labels and pure helpers. Money rules live in the database; these only format and
// pre-check input so the user sees problems before saving.

export const DOC_KINDS = {
  receipt: "سند قبض",
  supplier_payment: "سند صرف لمورد",
  customer_refund: "رد مبلغ لعميل",
  supplier_refund: "استرداد من مورد",
  direct_payment: "دفع مباشر للفندق/المورد",
  account_transfer: "تحويل بين حسابات",
  opening_balance: "رصيد افتتاحي",
  reversal: "قيد عكسي",
  expense: "مصروف (طلب تحويل)",
  other_income: "إيراد آخر",
} as const;
export type DocKind = keyof typeof DOC_KINDS;

export const DOC_STATUS = {
  draft: "طلب صرف (مسودة)",
  posted: "مُرحّل",
  cancelled: "ملغى",
  reversed: "معكوس",
} as const;
export type DocStatus = keyof typeof DOC_STATUS;

export const DOC_STATUS_TONE: Record<string, string> = {
  draft: "pending_confirmation",
  posted: "confirmed",
  cancelled: "cancelled",
  reversed: "no_show",
};

export const PAYMENT_STATUS = {
  no_charge: "لا يوجد مستحق",
  unpaid: "غير مسدد",
  partial: "مسدد جزئيًا",
  paid: "مسدد بالكامل",
  overpaid: "مدفوع بالزيادة",
} as const;
export const PAYMENT_STATUS_TONE: Record<string, string> = {
  no_charge: "draft",
  unpaid: "cancelled",
  partial: "pending_confirmation",
  paid: "confirmed",
  overpaid: "no_show",
};

export const ALLOCATION_SIDE = {
  customer: "تحصيل من العميل",
  supplier: "سداد للمورد",
  direct: "دفع مباشر للفندق",
} as const;

/** Methods that need a transfer / receipt number (mirrors fin_private.check_method). */
export const REFERENCE_METHOD_KINDS = [
  "bank_transfer",
  "bank_deposit",
  "wallet",
  "instant_transfer",
  "card",
];

export function label<T extends Record<string, string>>(
  map: T,
  value: string | null | undefined,
): string {
  if (!value) return "—";
  return (map as Record<string, string>)[value] ?? value;
}

/**
 * Parses a money input. Returns null for empty / invalid / non-positive values or more than two
 * decimals — the database rejects those too (no silent rounding).
 */
export function parseAmount(value: string): number | null {
  const v = value.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
}

/** Adds money values in cents to avoid floating point drift in on-screen totals. */
export function sumMoney(values: Array<number | string | null | undefined>): number {
  let cents = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    cents += Math.round(Number(v) * 100);
  }
  return cents / 100;
}

export function todayCairo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

/** Validates an allocation plan before sending it: positive amounts, total within the document. */
export function allocationPlanError(
  amount: number | null,
  plan: Array<{ amount: string; max: number }>,
): string {
  const used = plan.filter((p) => p.amount.trim() !== "");
  for (const p of used) {
    const n = parseAmount(p.amount);
    if (n === null) return "مبالغ التخصيص يجب أن تكون أرقامًا موجبة برقمين عشريين على الأكثر";
    if (n > p.max + 1e-9) return "مبلغ التخصيص أكبر من المتبقي على الحجز";
  }
  const total = sumMoney(used.map((p) => p.amount));
  if (amount !== null && total > amount + 1e-9) return "مجموع التخصيص أكبر من مبلغ السند";
  return "";
}

export function newKey(): string {
  return crypto.randomUUID();
}
