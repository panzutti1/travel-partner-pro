// What an email says about a booking: the service line (hotel / service and its dates), the payment date,
// the supplier's confirmation number — in the email's language.
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { serviceName, stayOf } from "@/features/documents/model";
import { formatMoney } from "@/features/operations/model";
import { bookedDetails } from "@/features/hotel-bookings/booked";
import type { EmailExtra } from "./EmailComposer";

export function dayText(v: string | null | undefined, lang: "ar" | "en") {
  if (!v) return "";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "ar-EG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** «فندق X، من 3 ديسمبر 2026 إلى 6 ديسمبر 2026» / «Hotel X, 3 December 2026 – 6 December 2026» */
export function serviceLine(b: BookingDetail, lang: "ar" | "en") {
  const name = b.kind === "service" ? serviceName(b.service) : b.hotel.name;
  const s = stayOf(b);
  const from = dayText(s.checkIn, lang);
  const to = s.checkOut && s.checkOut !== s.checkIn ? dayText(s.checkOut, lang) : "";
  if (!from) return name;
  if (lang === "en") return `${name}, ${from}${to ? ` – ${to}` : ""}`;
  return `${name}، ${to ? `من ${from} إلى ${to}` : `بتاريخ ${from}`}`;
}

/** Several services booked together: «فندق X، … + نقل — …» */
export function groupServiceLine(list: readonly BookingDetail[], lang: "ar" | "en") {
  return list
    .filter((b) => b.stage !== "cancelled")
    .map((b) => serviceLine(b, lang))
    .join(lang === "en" ? "; " : "؛ ");
}

export function bookingContext(
  b: BookingDetail,
  group?: readonly BookingDetail[] | null,
): (lang: "ar" | "en") => EmailExtra {
  const whole = group && group.length > 1 ? group : null;
  return (lang) => {
    const outstanding = (whole ?? [b]).reduce(
      (n, x) => n + (x.stage === "cancelled" ? 0 : x.outstanding),
      0,
    );
    return {
      ref: whole ? whole.map((x) => x.ref).join(" + ") : b.ref,
      service: whole ? groupServiceLine(whole, lang) : serviceLine(b, lang),
      dueDate:
        outstanding > 0.5 && b.customer_due?.date ? dayText(b.customer_due.date, lang) : undefined,
      confirmation: b.hotel_confirmation_no || undefined,
    };
  };
}

export const money = (v: number, currency: string) => formatMoney(v, currency);

const SUPPLIER_SKIP = new Set(["تليفون الفندق", "خصم للعميل", "سبب الخصم", "رقم التأكيد"]);

/**
 * The booking spelled out for the supplier (owner 2026-11-25: «بتفاصيل الحجز، بمواعيد، بعدد الغرف…»): one fact a
 * line, then the rooms with who is in them. No prices.
 */
export function supplierDetails(b: BookingDetail, lang: "ar" | "en" = "ar"): string {
  if (lang === "en") return supplierDetailsEn(b);
  const x = bookedDetails(b);
  const out: string[] = [];
  out.push(`${lang === "en" ? "Booking no." : "رقم الحجز"}: ${b.ref}`);
  for (const f of x.facts) if (!SUPPLIER_SKIP.has(f.label)) out.push(`${f.label}: ${f.value}`);
  if (x.rooms.length) {
    out.push(lang === "en" ? "Rooms:" : "الغرف:");
    for (const r of x.rooms)
      out.push(`• ${r.label}${r.names.length ? ` — ${r.names.join("، ")}` : ""}`);
  }
  if (x.names.length) out.push(`${lang === "en" ? "Names" : "الأسماء"}: ${x.names.join("، ")}`);
  if (b.notes?.trim()) out.push(`${lang === "en" ? "Notes" : "ملاحظات"}: ${b.notes.trim()}`);
  return out.join("\n");
}

// ------------------------------------------------------------------ English (owner 2026-12-06: «إيميل للفندق إنجليزي كمان»)
const MEAL_EN: Record<string, string> = {
  RO: "Room only",
  BB: "Bed & breakfast",
  HB: "Half board",
  FB: "Full board",
  AI: "All inclusive",
  UAI: "Ultra all inclusive",
};
const KIND_EN: Record<string, string> = {
  hotel: "Hotel",
  flight: "Flight",
  transport: "Transport",
  visa: "Visa",
  hajj: "Hajj",
  umrah: "Umrah",
  daytrip: "Day trip",
  other: "Service",
};
/** the room words agents type, in English (anything else stays as typed) */
const ROOM_EN: [RegExp, string][] = [
  [/سنجل|سينجل|فردي|مفرد/g, "Single"],
  [/دبل|دابل|مزدوج/g, "Double"],
  [/توين/g, "Twin"],
  [/تربل|تريبل|ثلاثي/g, "Triple"],
  [/كوادر[وى]|رباعي/g, "Quad"],
  [/سويت|جناح/g, "Suite"],
  [/فاميلي|عائلي/g, "Family"],
  [/مطل(ة)? على البحر|فيو بحر|سي فيو/g, "Sea view"],
  [/مطل(ة)? على البول|بول فيو/g, "Pool view"],
  [/جاردن فيو|مطل(ة)? على الحديقة/g, "Garden view"],
  [/غرفة|غرف/g, "Room"],
];
export function roomEn(name: string) {
  return ROOM_EN.reduce((t, [re, en]) => t.replace(re, en), name)
    .replace(/\s+/g, " ")
    .trim();
}
/** what the booking forms keep, labelled in English (prices and internal keys are never sent) */
const FIELD_EN: Record<string, string> = {
  hotel_name: "Hotel",
  city: "City",
  from: "From",
  to: "To",
  airline: "Airline",
  flight_no: "Flight no.",
  time: "Time",
  return_date: "Return date",
  class: "Class",
  program: "Programme",
  makkah_hotel: "Makkah hotel",
  madinah_hotel: "Madinah hotel",
  room: "Room type",
  country: "Country",
  visa_type: "Visa type",
  duration: "Duration",
  entries: "Entries",
  vehicle: "Vehicle",
  vehicle_type: "Vehicle type",
  driver_name: "Driver",
  driver_phone: "Driver phone",
  supervisor_phone: "Supervisor phone",
  destination: "Destination",
  start_time: "Start time",
  pax: "Persons",
  pickup: "Pickup point",
  description: "Details",
  seats: "Seats",
  go_place: "Departure point (going)",
  go_time: "Departure time (going)",
  go_arrive: "Arrival point (going)",
  back_place: "Departure point (return)",
  back_time: "Departure time (return)",
  back_arrive: "Arrival point (return)",
  arrival_time: "Arrival time",
  return_flight_no: "Return flight",
  return_time: "Return time",
  baggage: "Baggage",
  pnr: "PNR",
  processing: "Processing time",
  ready_date: "Ready on",
  stays: "Stays",
};
const TRIP_EN: Record<string, string> = { one: "One way", oneway: "One way", round: "Round trip" };
const nightsEn = (n: number) => (n === 1 ? "1 night" : `${n} nights`);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function supplierDetailsEn(b: BookingDetail): string {
  const out: string[] = [`Booking no.: ${b.ref}`];
  const put = (label: string, v: string | number | null | undefined) => {
    const t = String(v ?? "").trim();
    if (t) out.push(`${label}: ${t}`);
  };
  const rooms = (list: { qty: number; name: string; guest_names?: string[] }[]) => {
    const r = list.filter((x) => x.qty > 0);
    if (!r.length) return;
    out.push("Rooms:");
    for (const x of r) {
      const names = (x.guest_names ?? []).map((n) => n.trim()).filter(Boolean);
      out.push(`• ${x.qty} × ${roomEn(x.name)}${names.length ? ` — ${names.join(", ")}` : ""}`);
    }
  };
  const s = b.service;
  if (b.kind === "hotel" || !s) {
    put("Hotel", b.hotel.name);
    put("Address", b.hotel.address);
    put("Check-in", dayText(b.check_in, "en"));
    put("Check-out", dayText(b.check_out, "en"));
    put("Stay", b.nights ? nightsEn(b.nights) : "");
    put("Board", b.meal_plan ? (MEAL_EN[b.meal_plan] ?? b.meal_plan) : "");
    put("Children", b.children?.count ? String(b.children.count) : "");
    rooms(b.rooms);
  } else {
    const d = s.details ?? {};
    const hotel = s.kind === "hotel";
    put("Service", hotel ? "Hotel" : (KIND_EN[s.kind] ?? "Service"));
    if (!hotel) put("Description", s.title);
    put(hotel ? "Check-in" : "Date", dayText(s.date, "en"));
    for (const [k, label] of Object.entries(FIELD_EN)) {
      const v = String(d[k] ?? "").trim();
      if (!v || (hotel && k === "check_in")) continue;
      put(label, k === "trip" ? (TRIP_EN[v] ?? v) : isDay(v) ? dayText(v, "en") : v);
    }
    if (hotel) {
      put("Check-out", d["check_out"] ? dayText(d["check_out"], "en") : "");
      put("Board", d["meal_plan"] ? (MEAL_EN[d["meal_plan"]] ?? d["meal_plan"]) : "");
      if (b.ext_rooms?.length) rooms(b.ext_rooms);
      else put("Rooms", d["rooms"] ? roomEn(d["rooms"]) : "");
    }
    if (d["trip"] && !FIELD_EN["trip"]) put("Trip", TRIP_EN[d["trip"]] ?? d["trip"]);
    if (d["papers"]) put("Documents required", d["papers"].split("|").filter(Boolean).join(", "));
    if (!hotel || !b.ext_rooms?.length) {
      put("Persons", s.persons ? String(s.persons) : "");
      const names = s.guest_names.map((n) => n.trim()).filter(Boolean);
      if (names.length) put("Names", names.join(", "));
    }
  }
  const extras = (b.addons?.extras ?? []).map((e) => e.name).filter(Boolean);
  if (extras.length) put("Extras", extras.join(", "));
  if (b.notes?.trim()) put("Notes", b.notes.trim());
  return out.join("\n");
}
