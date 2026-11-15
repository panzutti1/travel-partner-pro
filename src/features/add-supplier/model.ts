// «إضافة مورد»: pure helpers for the step-by-step form (no React, no Supabase). The server checks
// everything again (accommodations rules, service_supplier_save, payment_terms_save).
import type { SupplierService } from "@/features/hotel-bookings/api";
import { scheduleText, termsText, type TermsForm } from "@/features/payments/model";

export type SupplierKind =
  "hotel" | "agent" | "transport" | "flight" | "visa" | "umrah" | "hajj" | "daytrip" | "other";

export const KIND_INFO: Record<SupplierKind, { label: string; hint: string }> = {
  hotel: { label: "فندق", hint: "فندق بنحجز فيه غرف — بعد الحفظ تضيف الغرف والأسعار" },
  agent: {
    label: "وسيط فنادق",
    hint: "شركة ماسكة فنادق وبنحجز عن طريقها — الحساب على الشركة",
  },
  transport: { label: "نقل", hint: "أتوبيسات، ليموزين، توصيل مطار" },
  flight: { label: "طيران", hint: "شركة طيران أو وكيل تذاكر" },
  visa: { label: "تأشيرات", hint: "مكتب بيطلع تأشيرات لدول معينة" },
  umrah: { label: "عمرة", hint: "شركة بتنفذ برامج العمرة" },
  hajj: { label: "حج", hint: "شركة بتنفذ برامج الحج" },
  daytrip: { label: "رحلات اليوم", hint: "يخوت، سفاري، غطس، داي يوز، جولات — اكتب أنواع الرحلات" },
  other: { label: "أي حاجة تانية", hint: "مرشد، تذاكر، أي مورد خدمة" },
};
export const KIND_ORDER: SupplierKind[] = [
  "hotel",
  "agent",
  "transport",
  "flight",
  "visa",
  "umrah",
  "hajj",
  "daytrip",
  "other",
];

export type Draft = {
  name: string;
  phone: string;
  email: string;
  // hotel
  /** «مباشر» or «وسيط» (then via = the company) */
  channel: "direct" | "intermediary";
  via: string;
  destination_id: string;
  stars: string;
  contracted: boolean;
  currency: string;
  tax_id: string;
  cr: string;
  // services
  from: string;
  to: string;
  countries: string;
  also_customer: boolean;
  notes: string;
};

export const emptyDraft = (): Draft => ({
  name: "",
  phone: "",
  email: "",
  channel: "direct",
  via: "",
  destination_id: "",
  stars: "",
  contracted: false,
  currency: "EGP",
  tax_id: "",
  cr: "",
  from: "",
  to: "",
  countries: "",
  also_customer: false,
  notes: "",
});

export const splitList = (s: string) =>
  s
    .split(/[،,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** First thing missing on the data step, or null. `docs` = how many hotel documents are attached. */
export function dataProblem(
  kind: SupplierKind,
  d: Draft,
  _docs: number,
  _docsNeeded: number,
): string | null {
  if (!d.name.trim()) return kind === "hotel" ? "اكتب اسم الفندق" : "اكتب اسم الشركة";
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()))
    return "البريد الإلكتروني مش مظبوط";
  // a hotel's tax number, registration and papers are optional (owner's decision)
  if (kind === "hotel")
    return d.channel === "intermediary" && !d.via ? "اختار الشركة الوسيط" : null;
  if (d.phone.replace(/\D/g, "").length < 7) return "اكتب رقم تليفون الشركة";
  if (kind === "transport" && (!d.from.trim() || !d.to.trim())) return "اكتب خط السير: من وإلى";
  if (kind === "visa" && splitList(d.countries).length === 0)
    return "اكتب دولة واحدة على الأقل للتأشيرات";
  return null;
}

/** The one service a new service supplier starts with (more can be added from «موردو الخدمات»). */
export function serviceFor(
  kind: Exclude<SupplierKind, "hotel" | "agent">,
  d: Draft,
): SupplierService {
  const route = kind === "transport" || kind === "flight";
  return {
    kind,
    title: "",
    countries: kind === "visa" ? splitList(d.countries) : [],
    route_from: route ? d.from.trim() : "",
    route_to: route ? d.to.trim() : "",
    notes: "",
    is_active: true,
    stops: [],
    schedules: [],
  };
}

/** Terms left as they start (nothing chosen) are not saved: the supplier keeps the default rule. */
export function termsChosen(f: TermsForm): boolean {
  return (
    Number(f.pre || 0) > 0 ||
    f.arrival ||
    f.hotel !== "none" ||
    f.sched.length > 0 ||
    f.notes.trim() !== ""
  );
}

/** Plain-language lines for the review step. */
export function reviewLines(kind: SupplierKind, d: Draft, f: TermsForm, boxName?: string) {
  const word = kind === "hotel" ? "للفندق" : "للمورد";
  const pay = f.sched.length
    ? scheduleText(f.sched)
    : "الحساب كله قبل الوصول بـ3 أيام (القاعدة العادية)";
  const customer = termsText({
    id: "",
    accommodation_id: null,
    party_id: null,
    min_prepay_pct: Number(f.pre || 0),
    arrival_account_id: f.arrival ? f.box || "x" : null,
    arrival_account_name: boxName ?? null,
    hotel_pay: f.hotel,
    hotel_max_pct: f.hotel === "part" ? Number(f.max) : f.hotel === "full" ? 100 : 0,
    notes: "",
    supplier_schedule: [],
  });
  return {
    who: `${KIND_INFO[kind].label}: ${d.name.trim()}`,
    pay: `بندفع ${word}: ${pay}`,
    customer: customer ? `العميل: ${customer}` : "العميل: أي دفعة لينا تكفي قبل الإرسال",
  };
}
