// «عميل جديد» (owner 2026-11-19): the kind first (شركة / هيئة / فرد), then the data we need. Pure helpers.
import type { CustomerKind } from "@/features/new-booking/api";
import { emptyKeys, keysProblem, type KeyContacts } from "./key-contacts";

export type CustomerExtra = {
  phone2: string;
  email: string;
  address: string;
  legal_name: string;
  tax_id: string;
  commercial_registration: string;
  contact_name: string;
  contact_phone: string;
  contact_job: string;
  notes: string;
  /** «المدير العام · مسؤول الحجوزات · المحاسب» (owner 2026-11-30), saved apart by `party_key_contacts_save` */
  gm_name: string;
  gm_phone: string;
  rh_name: string;
  rh_phone: string;
  acc_name: string;
  acc_phone: string;
};

export const EMPTY_EXTRA: CustomerExtra = {
  phone2: "",
  email: "",
  address: "",
  legal_name: "",
  tax_id: "",
  commercial_registration: "",
  contact_name: "",
  contact_phone: "",
  contact_job: "",
  notes: "",
  gm_name: "",
  gm_phone: "",
  rh_name: "",
  rh_phone: "",
  acc_name: "",
  acc_phone: "",
};

/** the three people's fields, apart from the rest of `_extra` */
const KEY_FIELDS = ["gm_name", "gm_phone", "rh_name", "rh_phone", "acc_name", "acc_phone"] as const;

/** the three people as `KeyContacts` (an individual has none) */
export function extraKeys(kind: CustomerKind, x: CustomerExtra): KeyContacts {
  const k = emptyKeys();
  if (kind === "individual") return k;
  k.gm = { name: x.gm_name, phone: x.gm_phone };
  k.reservations_head = { name: x.rh_name, phone: x.rh_phone };
  k.accountant = { name: x.acc_name, phone: x.acc_phone };
  return k;
}

/** fields that only a company / an authority has */
const ORG_ONLY = [
  "legal_name",
  "tax_id",
  "commercial_registration",
  "contact_name",
  "contact_phone",
  "contact_job",
  ...KEY_FIELDS,
] as const;

const phoneDigits = (v: string) => v.replace(/\D/g, "");
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The first thing to fix, in the agent's words ('' = fine). */
export function extraProblem(kind: CustomerKind, x: CustomerExtra): string {
  if (x.email.trim() && !EMAIL.test(x.email.trim())) return "الإيميل مش مكتوب صح";
  if (x.phone2.trim() && phoneDigits(x.phone2).length < 7) return "الرقم التاني مش صحيح";
  if (kind !== "individual" && x.contact_phone.trim() && phoneDigits(x.contact_phone).length < 7)
    return "رقم المسؤول مش صحيح";
  return keysProblem(extraKeys(kind, x));
}

/** What goes to `customer_create._extra`: trimmed, empty dropped, company fields only for organisations.
 *  The three people go too (the server ignores them; `createCustomer` saves them right after). */
export function extraPayload(kind: CustomerKind, x: CustomerExtra): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(x) as [keyof CustomerExtra, string][]) {
    if (kind === "individual" && (ORG_ONLY as readonly string[]).includes(k)) continue;
    const t = v.trim();
    if (t) out[k] = k === "email" ? t.toLowerCase() : t;
  }
  return out;
}

/** how many optional fields were typed (shown on the «بيانات زيادة» toggle) */
export const extraCount = (kind: CustomerKind, x: CustomerExtra) =>
  Object.keys(extraPayload(kind, x)).length;
