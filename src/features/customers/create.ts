// «عميل جديد» (owner 2026-11-19): the kind first (شركة / هيئة / فرد), then the data we need. Pure helpers.
import type { CompanyType, CustomerKind } from "@/features/new-booking/api";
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

// ── «تعديل بيانات العميل» = the same form, filled from what is saved (owner 2026-12-01) ─────────────────────────

/** a saved contact, as `party_contacts` returns it (`role` = one of the three people, null otherwise) */
export type SavedContact = {
  department: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  is_primary: boolean;
  is_active: boolean;
  created_at: string;
  role?: string | null;
};

/** the party columns the form shows */
export type SavedParty = {
  name: string;
  is_individual: boolean;
  org_kind: string | null;
  company_type: string | null;
  legal_name: string | null;
  tax_id: string | null;
  commercial_registration: string | null;
  address: string | null;
  notes: string | null;
};

export const PHONE2_NOTE = "رقم تاني / واتساب";

/** The saved customer read back into the creation form — the same contacts the server writes to:
 *  the main number = the primary contact that is not one of the three people (else the first with a phone);
 *  «رقم تاني / واتساب» = the contact with that note; the person we deal with = the first other «الإدارة» contact. */
export function customerFormFrom(
  p: SavedParty,
  contacts: readonly SavedContact[],
): {
  kind: CustomerKind;
  ctype: CompanyType | null;
  name: string;
  phone: string;
  extra: CustomerExtra;
} {
  const active = contacts.filter((c) => c.is_active);
  const plain = active.filter((c) => !c.role);
  const main = [...plain].sort(
    (a, b) =>
      Number(b.is_primary) - Number(a.is_primary) ||
      Number(Boolean(b.phone)) - Number(Boolean(a.phone)) ||
      a.created_at.localeCompare(b.created_at),
  )[0];
  const rest = plain.filter((c) => c !== main);
  const phone2 = rest.find((c) => c.department === "other" && c.notes === PHONE2_NOTE);
  const person = p.is_individual ? undefined : rest.find((c) => c.department === "management");
  const email = main?.email || rest.find((c) => c.email && !c.name && !c.phone)?.email || "";
  const key = (r: string) => active.find((c) => c.role === r);
  const kind: CustomerKind = p.is_individual
    ? "individual"
    : p.org_kind === "authority"
      ? "authority"
      : "company";
  const ctype =
    kind === "company" && (p.company_type === "travel_agency" || p.company_type === "staff_travel")
      ? p.company_type
      : null;
  const org = kind !== "individual";
  return {
    kind,
    ctype,
    name: p.name,
    phone: main?.phone ?? "",
    extra: {
      phone2: phone2?.phone ?? "",
      email,
      address: p.address ?? "",
      legal_name: org ? (p.legal_name ?? "") : "",
      tax_id: org ? (p.tax_id ?? "") : "",
      commercial_registration: org ? (p.commercial_registration ?? "") : "",
      contact_name: person?.name ?? "",
      contact_phone: person?.phone ?? "",
      contact_job: person?.notes ?? "",
      notes: p.notes ?? "",
      gm_name: key("gm")?.name ?? "",
      gm_phone: key("gm")?.phone ?? "",
      rh_name: key("reservations_head")?.name ?? "",
      rh_phone: key("reservations_head")?.phone ?? "",
      acc_name: key("accountant")?.name ?? "",
      acc_phone: key("accountant")?.phone ?? "",
    },
  };
}

/** What goes to `customer_update._extra`: EVERY field (an emptied box clears it), company fields only for
 *  organisations. */
export function extraForUpdate(kind: CustomerKind, x: CustomerExtra): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(x) as [keyof CustomerExtra, string][]) {
    if (kind === "individual" && (ORG_ONLY as readonly string[]).includes(k)) continue;
    const t = v.trim();
    out[k] = k === "email" ? t.toLowerCase() : t;
  }
  return out;
}
