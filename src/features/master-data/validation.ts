import { z } from "zod";
import {
  CASH_ACCOUNT_KINDS,
  CONTACT_DEPARTMENTS,
  CONTRACT_MODES,
  PAYMENT_METHOD_KINDS,
  RECORD_STATUS,
  SUPPLIER_TYPES,
} from "./model";

const keys = <T extends Record<string, string>>(map: T) =>
  Object.keys(map) as [Extract<keyof T, string>, ...Extract<keyof T, string>[]];
const text = (max: number) => z.string().trim().max(max, `الحد الأقصى ${max} حرف`);
const required = (max: number) =>
  z.string().trim().min(1, "هذا الحقل مطلوب").max(max, `الحد الأقصى ${max} حرف`);
const email = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "بريد إلكتروني غير صالح");
const num = () =>
  z.number({ invalid_type_error: "أدخل رقمًا صالحًا", required_error: "هذا الحقل مطلوب" });
const currency = z.string().regex(/^[A-Z]{3}$/, "اختر العملة");

export const partySchema = z
  .object({
    name: required(200),
    legal_name: text(200),
    category_id: z.string().uuid("اختر الفئة"),
    is_customer: z.boolean(),
    is_supplier: z.boolean(),
    supplier_types: z.array(z.enum(keys(SUPPLIER_TYPES))),
    tax_id: text(40),
    commercial_registration: text(40),
    default_currency: currency,
    payment_terms_days: num().int("أدخل عددًا صحيحًا").min(0).max(365),
    credit_limit: num().min(0, "لا يمكن أن يكون سالبًا").nullable(),
    address: text(500),
    notes: text(2000),
    status: z.enum(keys(RECORD_STATUS)),
  })
  .refine((v) => v.is_customer || v.is_supplier, {
    message: "حدد هل الجهة عميل أم مورد أم الاثنان",
    path: ["is_customer"],
  })
  .refine((v) => !v.is_supplier || v.supplier_types.length > 0, {
    message: "اختر نوع المورد",
    path: ["supplier_types"],
  })
  .transform((v) => ({
    ...v,
    supplier_types: v.is_supplier ? Array.from(new Set(v.supplier_types)) : [],
  }));
export type PartyInput = z.input<typeof partySchema>;
export type PartyValues = z.output<typeof partySchema>;

export const contactSchema = z
  .object({
    department: z.enum(keys(CONTACT_DEPARTMENTS)),
    name: text(120),
    phone: text(40),
    email,
    is_primary: z.boolean(),
    notes: text(500),
    is_active: z.boolean(),
  })
  .refine((v) => v.name !== "" || v.phone !== "" || v.email !== "", {
    message: "أدخل الاسم أو الهاتف أو البريد",
    path: ["name"],
  });
export type ContactValues = z.output<typeof contactSchema>;

export const accommodationSchema = z.object({
  name: required(200),
  destination_id: z.string().uuid().nullable(),
  address: text(500),
  stars: num().int().min(1).max(7).nullable(),
  phone: text(40),
  email,
  contract_mode: z.enum(keys(CONTRACT_MODES)),
  supplier_party_id: z.string().uuid().nullable(),
  intermediary_party_id: z.string().uuid().nullable().default(null),
  default_currency: currency,
  rules: text(2000),
  notes: text(2000),
  status: z.enum(keys(RECORD_STATUS)),
  weekend_days: z.array(z.number().int().min(1).max(7)).max(7),
  child_order: z.enum(["oldest_first", "youngest_first"]),
  // optional (owner's decision); when typed, the database keeps them unique
  tax_id: z.string().trim().max(40),
  commercial_registration: z.string().trim().max(40),
});
export type AccommodationValues = z.output<typeof accommodationSchema>;

export const roomTypeLinkSchema = z.object({
  room_type_id: z.string().uuid("اختر نوع الغرفة"),
  max_adults: num().int().min(1).max(20).nullable(),
  max_children: num().int().min(0).max(20).nullable(),
  notes: text(500),
  is_active: z.boolean(),
});
export type RoomTypeLinkValues = z.output<typeof roomTypeLinkSchema>;

export const cashAccountSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,20}$/, "الكود: حروف إنجليزية وأرقام و - فقط (حتى 20)"),
  name: required(120),
  kind: z.enum(keys(CASH_ACCOUNT_KINDS)),
  currency,
  bank_name: text(120),
  account_number: text(40),
  iban: text(40),
  holder_name: text(120),
  notes: text(1000),
  is_active: z.boolean(),
});
export type CashAccountValues = z.output<typeof cashAccountSchema>;

export const currencySchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "كود العملة 3 حروف إنجليزية مثل USD"),
  name_ar: required(60),
  symbol: text(8),
  decimals: num().int().min(0).max(4),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const governorateSchema = z.object({
  name: required(80),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const destinationSchema = z.object({
  name: required(80),
  governorate_id: z.string().uuid("اختر المحافظة").nullable(),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const roomTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{1,12}$/, "الكود: حروف إنجليزية كبيرة وأرقام مثل DBL"),
  name_ar: required(60),
  base_occupancy: num().int().min(1).max(20),
  max_children: num().int().min(0).max(6),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const vehicleTypeSchema = z.object({
  name_ar: required(60),
  seats: num().int().min(1).max(100),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const paymentMethodSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{2,30}$/, "الكود: حروف إنجليزية صغيرة وأرقام و _"),
  name_ar: required(60),
  kind: z.enum(keys(PAYMENT_METHOD_KINDS)),
  is_active: z.boolean(),
  sort_order: num().int(),
});
export const categorySchema = z.object({
  name: required(80),
  code_prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,6}$/, "البادئة: حتى 6 حروف إنجليزية مثل TA"),
  next_number: num().int().min(1, "يبدأ الترقيم من 1"),
  description: text(500),
  is_active: z.boolean(),
  sort_order: num().int(),
});

/** First validation message, for a single error line under the form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "راجع البيانات المدخلة.";
}

/** Parses a number input: '' → null, otherwise a finite number or NaN. */
export function numberOrNull(value: string): number | null {
  const t = value.trim();
  if (t === "") return null;
  return Number(t);
}
