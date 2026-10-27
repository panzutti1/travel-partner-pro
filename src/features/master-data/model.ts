// Phase 2 master data: labels and pure helpers shared by screens and tests.

export const SUPPLIER_TYPES = {
  hotel: "فندق",
  transport: "شركة نقل",
  agency: "وكالة / شركة سياحة",
  other: "أخرى",
} as const;
export type SupplierType = keyof typeof SUPPLIER_TYPES;
export const SUPPLIER_TYPE_KEYS = Object.keys(SUPPLIER_TYPES) as SupplierType[];

export const CONTACT_DEPARTMENTS = {
  reservations: "الحجوزات",
  accounts: "الحسابات",
  management: "الإدارة",
  operations: "التشغيل",
  other: "أخرى",
} as const;
export type ContactDepartment = keyof typeof CONTACT_DEPARTMENTS;

export const RECORD_STATUS = { active: "نشط", inactive: "موقوف", archived: "مؤرشف" } as const;
export type RecordStatus = keyof typeof RECORD_STATUS;

export const CONTRACT_MODES = { contracted: "متعاقد", on_request: "بالطلب" } as const;
export type ContractMode = keyof typeof CONTRACT_MODES;

export const CASH_ACCOUNT_KINDS = {
  cashbox: "خزينة نقدية",
  bank: "حساب بنكي",
  wallet: "محفظة إلكترونية",
  card_terminal: "ماكينة فيزا",
} as const;
export type CashAccountKind = keyof typeof CASH_ACCOUNT_KINDS;

export const PAYMENT_METHOD_KINDS = {
  cash: "نقدي",
  bank_transfer: "تحويل بنكي",
  bank_deposit: "إيداع بنكي",
  wallet: "محفظة إلكترونية",
  instant_transfer: "تحويل لحظي",
  card: "بطاقة",
  hotel_direct: "تحصيل مباشر لدى الفندق",
  other: "أخرى",
} as const;
export type PaymentMethodKind = keyof typeof PAYMENT_METHOD_KINDS;

export const PARTY_KIND_FILTERS = {
  all: "الكل",
  customer: "العملاء",
  supplier: "الموردون",
  both: "عميل ومورد",
  hotel: "فنادق",
  transport: "شركات نقل",
  agency: "وكالات",
  other: "موردون آخرون",
} as const;
export type PartyKindFilter = keyof typeof PARTY_KIND_FILTERS;

export function isKey<T extends Record<string, string>>(
  map: T,
  value: string,
): value is Extract<keyof T, string> {
  return Object.prototype.hasOwnProperty.call(map, value);
}

export function label<T extends Record<string, string>>(
  map: T,
  value: string | null | undefined,
): string {
  if (!value) return "—";
  return isKey(map, value) ? (map[value] ?? value) : value;
}

export function partyRoleLabel(p: { is_customer: boolean; is_supplier: boolean }): string {
  if (p.is_customer && p.is_supplier) return "عميل ومورد";
  if (p.is_customer) return "عميل";
  if (p.is_supplier) return "مورد";
  return "—";
}

export function supplierTypesLabel(types: readonly string[] | null | undefined): string {
  if (!types || types.length === 0) return "";
  return types.map((t) => label(SUPPLIER_TYPES, t)).join("، ");
}

/**
 * Same normalization as public.md_name_key in the database, used for the
 * duplicate warning while typing (the database enforces it on save).
 */
export function nameKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();
}

type DbError = { code?: string | undefined; message?: string | undefined } | null | undefined;

/** Maps PostgREST/Postgres errors to Arabic messages without leaking internals. */
export function dbErrorMessage(
  error: DbError,
  fallback = "تعذر حفظ البيانات. حاول مرة أخرى.",
): string {
  if (!error) return fallback;
  switch (error.code) {
    case "23505":
      return error.message && /[؀-ۿ]/.test(error.message)
        ? error.message
        : "يوجد سجل بنفس الاسم أو الكود. ابحث عنه بدل إنشاء سجل مكرر.";
    case "42501":
      return error.message && /[؀-ۿ]/.test(error.message)
        ? error.message
        : "ليس لديك صلاحية تنفيذ هذا الإجراء.";
    case "23514":
    case "23503":
      return error.message && /[؀-ۿ]/.test(error.message)
        ? error.message
        : "البيانات المدخلة غير صالحة. راجع الحقول المطلوبة.";
    case "23P01":
      return "يوجد سعر نشط آخر لنفس الفندق والمورد/العميل والوجبات والعملة في نفس الفترة. عدّل الفترة أو أرشف السعر القديم.";
    case "23502":
      return "يوجد حقل مطلوب فارغ.";
    default:
      return fallback;
  }
}

export const PAGE_SIZE = 25;

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}
