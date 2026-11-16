// A supplier company (owner 2026-11-16): one company, many services. Pure helpers for the form used by
// «إضافة مورد», the supplier profile («عدّل البيانات والخدمات») and the quick add inside «خارجي».
// Saved by public.supplier_company_save(party, payload).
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
    is_customer: d.isCustomer,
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
export function companyFromProfile(p: SupplierProfile): CompanyDraft {
  const first = p.contacts.find((c) => c.is_primary) ?? p.contacts[0];
  const person = p.contacts.find((c) => c !== first) ?? null;
  return {
    name: p.party.name,
    phone: first?.phone ?? "",
    email: first?.email ?? "",
    contactName: person?.name ?? "",
    contactPhone: person?.phone ?? "",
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
    notes: p.party.notes,
  };
}

export const confirmText = (via: string | null | undefined, hours: number | null | undefined) => {
  const v = CONFIRM_VIA.find(([k]) => k === (via ?? ""))?.[1];
  const parts = [via ? `بيأكد ب${v}` : "", hours != null ? `في حدود ${hours} ساعة` : ""];
  return parts.filter(Boolean).join(" ");
};
