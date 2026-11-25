// What an email says about a booking: the service line (hotel / service and its dates), the payment date,
// the supplier's confirmation number — in the email's language.
import type { BookingDetail } from "@/features/hotel-bookings/api";
import { serviceName, stayOf } from "@/features/documents/model";
import { formatMoney } from "@/features/operations/model";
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
    const outstanding = (whole ?? [b]).reduce((n, x) => n + (x.stage === "cancelled" ? 0 : x.outstanding), 0);
    return {
      ref: whole ? whole.map((x) => x.ref).join(" + ") : b.ref,
      service: whole ? groupServiceLine(whole, lang) : serviceLine(b, lang),
      dueDate: outstanding > 0.5 && b.customer_due?.date ? dayText(b.customer_due.date, lang) : undefined,
      confirmation: b.hotel_confirmation_no || undefined,
    };
  };
}

export const money = (v: number, currency: string) => formatMoney(v, currency);
