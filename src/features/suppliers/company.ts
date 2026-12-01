// A supplier company (owner 2026-11-16): one company, many services. Pure helpers for the form used by
// «إضافة مورد», the supplier profile («عدّل البيانات والخدمات») and the quick add inside «خارجي».
// Saved by public.supplier_company_save(party, payload).
import type { ClassifyKind } from "@/features/customers/api";
import type { SupplierProfile } from "./model";

export type ServiceKind = "transport" | "flight" | "visa" | "umrah" | "hajj" | "daytrip" | "other";
export type Offer = "agent" | ServiceKind;
export const OFFERS: [Offer, string, string][] = [
  ["agent", "وسيط فنادق", "بنحجز عن طريقها فنادق"],
  ["transport", "نقل", "أتوبيسات، ليموزين، مطار"],
  ["flight", "طيران", "تذاكر"],
  ["visa", "تأشيرات", "لدول معينة"],
  ["umrah", "عمرة", "برامج عمرة"],
  ["hajj", "حج", "برامج حج"],
  ["daytrip", "رحلات اليوم", "يخوت، سفاري، غطس…"],
  ["other", "حاجة تانية", "مرشد، تذاكر، …"],
];
export const CONFIRM_VIA: [string, string][] = [
  ["", "مش محدد"],
  ["whatsapp", "واتساب"],
  ["email", "إيميل"],
  ["phone", "تليفون"],
  ["portal", "موقع / سيستم الشركة"],
  ["other", "طريقة تانية"],
];

/** One row the company offers (a route, a country list, a trip type…). `id` keeps an existing one. */
export type SvcRow = {
  key: number;
  id?: string | undefined;
  kind: ServiceKind;
  title: string;
  from: string;
  to: string;
  countries: string;
};

export type CompanyDraft = {
  name: string;
  phone: string;
  email: string;
  contactName: string;
  contactPhone: string;
  agent: boolean;
  services: SvcRow[];
  deal: "" | "contracted" | "external";
  currency: string;
  confirmVia: string;
  confirmHours: string;
  isCustomer: boolean;
  /** he was a customer already (the tick only keeps it); otherwise ticking asks his kind as a customer */
  wasCustomer: boolean;
  customerKind: ClassifyKind | null;
  notes: string;
};

let seq = 1;
const key = () => seq++;
export const newRow = (kind: ServiceKind, p: Partial<SvcRow> = {}): SvcRow => ({
  key: key(),
  kind,
  title: "",
  from: "",
  to: "",
  countries: "",
  ...p,
});

export const emptyCompany = (preset?: Offer, p: Partial<SvcRow> = {}): CompanyDraft => ({
  name: "",
  phone: "",
  email: "",
  contactName: "",
  contactPhone: "",
  agent: preset === "agent",
  services: preset && preset !== "agent" ? [newRow(preset, p)] : [],
  deal: "external",
  currency: "EGP",
  confirmVia: "",
  confirmHours: "",
  isCustomer: false,
  wasCustomer: false,
  customerKind: null,
  notes: "",
});

const split = (s: string) =>
  s
    .split(/[،,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

export const offers = (d: CompanyDraft) =>
  new Set<Offer>([...(d.agent ? (["agent"] as Offer[]) : []), ...d.services.map((s) => s.kind)]);

/** Turn an offer on (with one empty row) or off (its rows go). */
export function toggleOffer(d: CompanyDraft, o: Offer, on: boolean): CompanyDraft {
  if (o === "agent") return { ...d, agent: on };
  if (!on) return { ...d, services: d.services.filter((s) => s.kind !== o) };
  if (d.services.some((s) => s.kind === o)) return d;
  return { ...d, services: [...d.services, newRow(o)] };
}

/** The first thing wrong, or null (the server checks again). */
export function companyProblem(d: CompanyDraft): string | null {
  if (d.name.trim().length < 2) return "اكتب اسم الشركة";
  if (d.phone.replace(/\D/g, "").length < 7) return "اكتب رقم تليفون الشركة";
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()))
    return "البريد الإلكتروني مش مظبوط";
  if (d.contactPhone.trim() && d.contactPhone.replace(/\D/g, "").length < 7)
    return "رقم الشخص المسؤول مش مظبوط";
  if (!d.agent && d.services.length === 0)
    return "اختار الشركة بتقدم إيه (وسيط فنادق أو خدمة واحدة على الأقل)";
  for (const s of d.services) {
    if (s.kind === "transport" && (!s.from.trim() || !s.to.trim()))
      return "اكتب خط النقل: من وإلى (أو شيل السطر الفاضي)";
    if (s.kind === "visa" && split(s.countries).length === 0)
      return "اكتب دولة واحدة على الأقل للتأشيرات";
  }
  if (d.isCustomer && !d.wasCustomer && !d.customerKind)
    return "اختار نوعه كعميل: شركة سياحة / شركة لموظفيها / هيئة";
  const h = d.confirmHours.trim();
  if (h && !(Number(h) >= 0 && Number(h) <= 720)) return "مدة التأكيد بالساعات من 0 لحد 720";
  return null;
}

export function companyPayload(d: CompanyDraft) {
  return {
    name: d.name.trim(),
    phone: d.phone.trim(),
    email: d.email.trim(),
    contact_name: d.contactName.trim(),
    contact_phone: d.contactPhone.trim(),
    agent: d.agent,
    // a new customer goes through `party_make_customer` with his kind (`saveCompanyFull`)
    is_customer: d.isCustomer && d.wasCustomer,
    notes: d.notes.trim(),
    currency: d.currency,
    deal_mode: d.deal,
    confirm_via: d.confirmVia,
    confirm_hours: d.confirmHours.trim() === "" ? "" : String(Math.round(Number(d.confirmHours))),
    services: d.services.map((s) => ({
      ...(s.id ? { id: s.id } : {}),
      kind: s.kind,
      title: s.title.trim(),
      countries: s.kind === "visa" ? split(s.countries) : [],
      route_from: s.kind === "transport" || s.kind === "flight" ? s.from.trim() : "",
      route_to: s.kind === "transport" || s.kind === "flight" ? s.to.trim() : "",
      is_active: true,
    })),
  };
}

const KINDS = new Set(["transport", "flight", "visa", "umrah", "hajj", "daytrip", "other"]);

/** The profile as the edit form starts. */
/** a saved contact with its role (`party_contacts`; `role` = one of the three key people, null otherwise) */
export type RoleContact = {
  department: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  is_active: boolean;
  created_at: string;
  role?: string | null;
};

/** The edit form filled from what is saved (owner 2026-12-01: «مش بيجيب نفس البيانات»). The company's number and
 *  e-mail = its main contact that is not one of the three key people (they have their own card); the person we
 *  deal with = another such contact, else the name kept on the main contact (that is where `supplier_company_save`
 *  puts a name typed without a number). `contacts` = `party_contacts` rows (with `role`); without them the
 *  profile's list is used as before. */
export function companyFromProfile(
  p: SupplierProfile,
  contacts?: readonly RoleContact[],
): CompanyDraft {
  const list: RoleContact[] = contacts
    ? contacts.filter((c) => c.is_active)
    : p.contacts.map((c, i) => ({ ...c, is_active: true, created_at: String(i).padStart(6, "0") }));
  const plain = list.filter((c) => !c.role);
  const main = [...plain].sort(
    (a, b) =>
      Number(b.is_primary) - Number(a.is_primary) ||
      Number(Boolean(b.phone)) - Number(Boolean(a.phone)) ||
      a.created_at.localeCompare(b.created_at),
  )[0];
  const person = plain.find((c) => c !== main && (c.name || c.phone));
  const ownName = main?.name && main.name.trim() !== p.party.name.trim() ? main.name.trim() : "";
  return {
    name: p.party.name,
    // no plain contact with a number (only the key people): the first number we have, so the form can save
    phone: main?.phone || list.find((c) => c.phone)?.phone || "",
    email: main?.email || plain.find((c) => c.email)?.email || "",
    contactName: person ? (person.name ?? "") : ownName,
    contactPhone: person ? (person.phone ?? "") : "",
    agent: p.party.types.includes("agency"),
    services: p.services
      .filter((s) => KINDS.has(s.kind))
      .map((s) =>
        newRow(s.kind as ServiceKind, {
          id: s.id,
          title: s.title,
          from: s.from,
          to: s.to,
          countries: (s.countries ?? []).join("، "),
        }),
      ),
    deal: p.party.deal_mode ?? "",
    currency: p.party.default_currency ?? "EGP",
    confirmVia: p.party.confirm_via ?? "",
    confirmHours: p.party.confirm_hours == null ? "" : String(p.party.confirm_hours),
    isCustomer: p.party.is_customer,
    wasCustomer: p.party.is_customer,
    customerKind: null,
    notes: p.party.notes,
  };
}

export const confirmText = (via: string | null | undefined, hours: number | null | undefined) => {
  const v = CONFIRM_VIA.find(([k]) => k === (via ?? ""))?.[1];
  const parts = [via ? `بيأكد ب${v}` : "", hours != null ? `في حدود ${hours} ساعة` : ""];
  return parts.filter(Boolean).join(" ");
};
