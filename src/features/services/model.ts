// «إضافة خدمة» (owner 2026-11-16): pick the service, then «داخلي» (an offer with fixed prices with us)
// or «خارجي» (no prices — we call the supplier each time), then its data and the ONE supplier giving it.
// Pure helpers; the server checks again (service_offer_save / supplier_service_add).
import type { FlightSchedule, TransportStop } from "@/features/hotel-bookings/api";
import type { OfferKind } from "@/features/new-booking/api";

export type Mode = "internal" | "external";

export const MODE_INFO: Record<Mode, { label: string; hint: string }> = {
  internal: {
    label: "داخلي — بأسعار ثابتة",
    hint: "تكلفة المورد وسعر البيع متسجلين عندنا، وفريق الحجز بيختارها من «عروضنا» والسعر بينزل لوحده",
  },
  external: {
    label: "خارجي — من غير أسعار",
    hint: "بنكلم المورد ونسأله على السعر كل مرة؛ الشركة بتظهر لفريق الحجز في «خارجي»",
  },
};

export type ExternalDraft = {
  from: string;
  to: string;
  countries: string;
  title: string;
  notes: string;
  stops: TransportStop[];
  schedules: FlightSchedule[];
};
export const emptyExternal = (): ExternalDraft => ({
  from: "",
  to: "",
  countries: "",
  title: "",
  notes: "",
  stops: [],
  schedules: [],
});

const split = (s: string) =>
  s
    .split(/[،,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** What the kind asks for in «خارجي». */
export const EXTERNAL_TITLE: Partial<
  Record<OfferKind, { label: string; required: boolean; ph: string }>
> = {
  daytrip: { label: "نوع الرحلة", required: true, ph: "يخت، سفاري، غطس…" },
  other: { label: "الخدمة بالظبط", required: true, ph: "مرشد سياحي، تذاكر متحف…" },
  umrah: { label: "وصف البرامج (اختياري)", required: false, ph: "عمرة اقتصادي 15 يوم" },
  hajj: { label: "وصف البرامج (اختياري)", required: false, ph: "حج سياحي" },
};

export function externalProblem(
  kind: OfferKind,
  d: ExternalDraft,
  supplierId: string,
): string | null {
  if (kind === "transport" && (!d.from.trim() || !d.to.trim())) return "اكتب خط النقل: من وإلى";
  if (kind === "visa" && split(d.countries).length === 0) return "اكتب دولة واحدة على الأقل";
  const t = EXTERNAL_TITLE[kind];
  if (t?.required && d.title.trim().length < 2) return `اكتب ${t.label}`;
  if (!supplierId) return "اختار المورد اللي بيقدم الخدمة (أو ضيفه)";
  return null;
}

/** The item for public.supplier_service_add. */
export function externalItem(kind: OfferKind, d: ExternalDraft) {
  const route = kind === "transport" || kind === "flight";
  return {
    kind,
    title: EXTERNAL_TITLE[kind] ? d.title.trim() : "",
    countries: kind === "visa" ? split(d.countries) : [],
    route_from: route ? d.from.trim() : "",
    route_to: route ? d.to.trim() : "",
    notes: d.notes.trim(),
    ...(kind === "transport" ? { stops: d.stops.filter((s) => s.place.trim()) } : {}),
    ...(kind === "flight" ? { schedules: d.schedules } : {}),
  };
}

/** The same service, pre-ticked when the supplier is added from inside the form. */
export function externalPreset(kind: OfferKind, d: ExternalDraft) {
  return {
    from: d.from.trim(),
    to: d.to.trim(),
    countries: d.countries.trim(),
    title: EXTERNAL_TITLE[kind] ? d.title.trim() : "",
  };
}
