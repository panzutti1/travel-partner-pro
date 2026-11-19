// «عميل جديد» (owner 2026-11-19): the kind first (شركة / هيئة / فرد), then the data we need. Pure helpers.
import type { CustomerKind } from "@/features/new-booking/api";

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
};

/** fields that only a company / an authority has */
const ORG_ONLY = [
  "legal_name",
  "tax_id",
  "commercial_registration",
  "contact_name",
  "contact_phone",
  "contact_job",
] as const;

const phoneDigits = (v: string) => v.replace(/\D/g, "");
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The first thing to fix, in the agent's words ('' = fine). */
export function extraProblem(kind: CustomerKind, x: CustomerExtra): string {
  if (x.email.trim() && !EMAIL.test(x.email.trim())) return "الإيميل مش مكتوب صح";
  if (x.phone2.trim() && phoneDigits(x.phone2).length < 7) return "الرقم التاني مش صحيح";
  if (kind !== "individual" && x.contact_phone.trim() && phoneDigits(x.contact_phone).length < 7)
    return "رقم المسؤول مش صحيح";
  return "";
}

/** What goes to `customer_create._extra`: trimmed, empty dropped, company fields only for organisations. */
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
