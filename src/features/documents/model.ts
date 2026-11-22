// Customer documents from a booking file: voucher, quote / invoice, payment receipt. Pure helpers:
// the lines and totals of each document, Arabic amounts in words, and WhatsApp links/messages.
import { MEAL_PLANS, dateAr } from "@/features/operations/model";
import type { BookingDetail, DetailPayment } from "@/features/hotel-bookings/api";
import { SERVICE_FIELDS, SERVICE_KINDS, serviceSummary } from "@/features/hotel-bookings/model";

export type DocKind = "voucher" | "quote" | "invoice" | "receipt";

export const DOC_TITLE: Record<DocKind, string> = {
  voucher: "فاوتشر حجز",
  quote: "عرض سعر",
  invoice: "بيان حساب",
  receipt: "إيصال استلام",
};

export const mealText = (m: string) =>
  MEAL_PLANS[(m in MEAL_PLANS ? m : "") as keyof typeof MEAL_PLANS] || m;

const serviceKindText = (k: string | null | undefined) =>
  k && k in SERVICE_KINDS ? SERVICE_KINDS[k as keyof typeof SERVICE_KINDS] : "خدمة";

/**
 * What the customer reads for a service: a hotel bought outside is just the hotel's name (owner 2026-11-19: never
 * «فندق خارجي / داخلي» on customer papers), other services «نقل — …».
 */
export function serviceName(
  s: { kind: string; title: string; details?: Record<string, string> | null } | null | undefined,
) {
  if (!s) return "";
  if (s.kind === "hotel")
    return (s.details?.["hotel_name"] ?? "").trim() || s.title.replace(/^فندق\s+/, "");
  return `${serviceKindText(s.kind)} — ${s.title}`;
}

/**
 * The hotel phone a customer paper may show (owner 2026-11-22: a booking through a broker / outside never shows who
 * provides the service). A service line's «hotel» phone is the SUPPLIER's, so it is hidden there — except a registered
 * hotel bought direct, where the supplier IS the hotel.
 */
export const paperHotelPhone = (b: BookingDetail): string =>
  b.kind === "service" && !(b.service?.kind === "hotel" && b.service.details?.["channel"] === "direct")
    ? ""
    : (b.hotel.phone ?? "");

/**
 * The stay a document shows: a contracted hotel from the booking, an outside hotel from its own details (the
 * booking row of an outside hotel has one date and no nights).
 */
export function stayOf(b: BookingDetail): {
  checkIn: string;
  checkOut: string;
  nights: number;
  meal: string;
} {
  if (b.kind === "service" && b.service?.kind === "hotel") {
    const d = (b.service.details ?? {}) as Record<string, unknown>;
    const ci = String(d["check_in"] ?? "") || b.check_in;
    const co = String(d["check_out"] ?? "") || b.check_out;
    const span = ci && co ? Math.round((Date.parse(co) - Date.parse(ci)) / 86_400_000) : 0;
    return {
      checkIn: ci,
      checkOut: co,
      nights: Number(d["nights"]) || Math.max(span, 0),
      meal: String(d["meal_plan"] ?? ""),
    };
  }
  return { checkIn: b.check_in, checkOut: b.check_out, nights: b.nights, meal: b.meal_plan ?? "" };
}

/** An outside hotel's rooms as priced lines: one line per room type at its price for the whole stay. */
function outsideHotelLines(b: BookingDetail, base: number): DocLine[] | null {
  const d = (b.service?.details ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(d["room_lines"])
    ? (d["room_lines"] as Record<string, unknown>[])
    : [];
  if (!lines.length) return null;
  const hotel = serviceName(b.service);
  const nights = stayOf(b).nights || 1;
  const wk = Math.min(nights, Number(d["weekend_nights"]) || 0);
  const stay = `${nights} ${nights === 1 ? "ليلة" : "ليالي"}${d["meal_plan"] ? ` · ${mealText(String(d["meal_plan"]))}` : ""}`;
  const out: DocLine[] = lines.map((x) => {
    const qty = Math.max(1, Number(x["qty"]) || 1);
    const night = Number(x["sell_night"]) || 0;
    const weekend = Number(x["sell_weekend"]) || night;
    const unit = Math.round(((nights - wk) * night + wk * weekend) * 100) / 100;
    return {
      description: `غرف ${String(x["room"] ?? "").trim()} — ${hotel}`,
      detail: stay,
      qty,
      unit,
      total: Math.round(unit * qty * 100) / 100,
    };
  });
  const kids = Number(d["children_sell"]) || 0;
  const kidCount = Number(d["children"]) || 0;
  if (kids > 0)
    out.push({
      description: `أطفال — ${hotel}`,
      detail: stay,
      qty: Math.max(1, kidCount),
      unit: Math.round((kids / Math.max(1, kidCount)) * 100) / 100,
      total: kids,
    });
  const sum = out.reduce((t, l) => t + l.total, 0);
  // the booked price was typed another way (old bookings): keep one line rather than show wrong numbers
  return Math.abs(sum - base) < 0.5 ? out : null;
}

/** "دبل (DBL)" */
export const roomLabel = (r: { name: string; code: string }) =>
  r.code && r.code !== r.name ? `${r.name} (${r.code})` : r.name;

/** Voucher title: hotel or the kind of service. */
export function voucherTitle(b: BookingDetail): string {
  if (b.kind === "service" && b.service?.kind !== "hotel")
    return `فاوتشر ${serviceKindText(b.service?.kind)}`;
  return "فاوتشر حجز فندق";
}

/** Shown across the voucher when the hotel/supplier hasn't confirmed yet, or it was cancelled. */
export function voucherWarning(b: BookingDetail): string | null {
  if (b.stage === "cancelled") return "ملغى";
  if (b.stage === "awaiting" || b.stage === "hotel_confirmation" || !b.hotel_confirmation_no)
    return "غير مؤكد بعد";
  return null;
}

/** Labelled service details in the agent's order, empty ones left out. */
export function serviceDetails(b: BookingDetail): [string, string][] {
  const s = b.service;
  if (!s) return [];
  const fields = SERVICE_FIELDS[s.kind as keyof typeof SERVICE_FIELDS] ?? [];
  const d = s.details ?? {};
  return fields
    .map((f) => [f.label.replace(/ \(.*\)$/, ""), (d[f.key] ?? "").trim()] as [string, string])
    .filter(([, v]) => v);
}

export type DocLine = {
  description: string;
  detail: string;
  qty: number;
  unit: number;
  total: number;
};

/** Priced lines of a quote / invoice (selling prices only — never costs). */
/** «إضافات وخصومات» as invoice lines: each extra, then the customer's discount (negative). */
export function addonLines(b: Pick<BookingDetail, "addons">): DocLine[] {
  const a = b.addons;
  if (!a) return [];
  const out: DocLine[] = (a.extras ?? []).map((e) => ({
    description: `إضافة — ${e.name}`,
    detail: "",
    qty: 1,
    unit: Number(e.sell),
    total: Number(e.sell),
  }));
  const d = Number(a.customer_discount ?? 0);
  if (d > 0) out.push({ description: "خصم", detail: "", qty: 1, unit: -d, total: -d });
  return out;
}

export function docLines(b: BookingDetail): DocLine[] {
  const extra = addonLines(b);
  if (b.kind === "service" && b.service) {
    const s = b.service;
    const qty = Math.max(1, s.persons || 1);
    // the service line itself = what is due without its extras / discount
    const base = Math.round((Number(b.due) - extra.reduce((t, l) => t + l.total, 0)) * 100) / 100;
    if (s.kind === "hotel") {
      const rooms = outsideHotelLines(b, base);
      if (rooms) return [...rooms, ...extra];
      return [
        {
          description: serviceName(s),
          detail: serviceSummary(s.kind, s.details),
          qty: 1,
          unit: base,
          total: base,
        },
        ...extra,
      ];
    }
    return [
      {
        description: serviceName(s),
        detail: serviceSummary(s.kind, s.details),
        qty,
        unit: Math.round((base / qty) * 100) / 100,
        total: base,
      },
      ...extra,
    ];
  }
  const stay = `${b.nights} ${b.nights === 1 ? "ليلة" : "ليالي"} · ${mealText(b.meal_plan)}`;
  const rooms: DocLine[] = b.rooms.map((r) => ({
    description: `غرف ${r.name} — ${b.hotel.name}`,
    detail: stay,
    qty: r.qty,
    unit: Number(r.unit_total),
    total: Number(r.total),
  }));
  // children: one line per room type, ages in the detail (free children show with 0)
  const byRoom = new Map<string, { name: string; ages: number[]; total: number }>();
  for (const c of b.children?.lines ?? []) {
    const g = byRoom.get(c.room_code) ?? { name: c.room_name, ages: [], total: 0 };
    g.ages.push(Number(c.age));
    g.total += Number(c.sell);
    byRoom.set(c.room_code, g);
  }
  const kids: DocLine[] = [...byRoom.values()].map((g) => ({
    description: `أطفال في غرف ${g.name} — ${b.hotel.name}`,
    detail: `سن ${[...g.ages].sort((x, y) => y - x).join(" و")} · ${stay}`,
    qty: g.ages.length,
    unit: Math.round((g.total / g.ages.length) * 100) / 100,
    total: Math.round(g.total * 100) / 100,
  }));
  return [...rooms, ...kids, ...extra];
}

/** Children of one room type, room by room: «غرفة 1: طفلين (سن 9 و4)». */
export function roomKids(ages: readonly (readonly number[])[] | undefined): string[] {
  return (ages ?? [])
    .map((a, i) => (a.length ? `غرفة ${i + 1}: ${kidsLabel(a)}` : ""))
    .filter(Boolean);
}
function kidsLabel(ages: readonly number[]): string {
  const n = ages.length;
  const word = n === 1 ? "طفل" : n === 2 ? "طفلين" : `${n} أطفال`;
  return `${word} (سن ${[...ages].sort((x, y) => y - x).join(" و")})`;
}

/** Payments finance hasn't confirmed yet (a transfer still waiting): never shown as paid on customer documents. */
export function unconfirmedPaid(b: BookingDetail) {
  return (b.payments ?? [])
    .filter((p) => p.check === "pending" && p.currency === b.currency)
    .reduce((s, p) => s + Number(p.amount), 0);
}
/**
 * One line per payment the customer actually made (owner 2026-11-23: «التحويل يكون بيان واحد مش متقسم»): a transfer
 * (or cash / balance) spread over several services of the booking (`booking_group_pay`, one receipt per service)
 * comes back as ONE line — same day, currency, way, account and transfer number (cash: same moment) — with its
 * receipt numbers joined.
 */
export function mergePayments<
  P extends Pick<
    DetailPayment,
    | "ref"
    | "date"
    | "amount"
    | "currency"
    | "account"
    | "method"
    | "transfer_ref"
    | "from_balance"
    | "created_at"
  >,
>(list: readonly P[]): (P & { refs: string[] })[] {
  const out: (P & { refs: string[] })[] = [];
  const keyOf = (p: P) =>
    [
      p.date,
      p.currency,
      p.from_balance ? "balance" : (p.method ?? ""),
      p.account ?? "",
      p.transfer_ref.trim() || `@${(p.created_at ?? "").slice(0, 19)}`,
    ].join("|");
  const at = new Map<string, number>();
  for (const p of list) {
    const k = keyOf(p);
    const i = at.get(k);
    if (i === undefined) {
      at.set(k, out.length);
      out.push({ ...p, refs: [p.ref] });
    } else {
      const m = out[i]!;
      m.amount = Math.round((Number(m.amount) + Number(p.amount)) * 100) / 100;
      if (!m.refs.includes(p.ref)) m.refs.push(p.ref);
    }
  }
  return out;
}

export const confirmedPayments = (b: BookingDetail) =>
  (b.payments ?? []).filter((p) => p.check !== "pending");

export function docTotals(b: BookingDetail) {
  const total = Number(b.due);
  const paid = Math.round((Number(b.paid) - unconfirmedPaid(b)) * 100) / 100;
  return { total, paid, remaining: Math.round((total - paid) * 100) / 100 };
}

/** Every receiver name of the booking, room by room. */
export function receivers(b: BookingDetail): string[] {
  if (b.kind === "service") return (b.service?.guest_names ?? []).filter((n) => n?.trim());
  return b.rooms.flatMap((r) => (r.guest_names ?? []).filter((n) => n?.trim()));
}

export const receiptTitle = (p: DetailPayment) =>
  p.from_balance
    ? "إيصال خصم من الرصيد"
    : p.account_kind === "cashbox"
      ? "إيصال استلام نقدية"
      : "إيصال استلام مبلغ";

// ------------------------------------------------------------------ amounts in words (تفقيط)
const ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const TEENS = [
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];
const TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUNDREDS = [
  "",
  "مائة",
  "مائتان",
  "ثلاثمائة",
  "أربعمائة",
  "خمسمائة",
  "ستمائة",
  "سبعمائة",
  "ثمانمائة",
  "تسعمائة",
];

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h] ?? "");
  if (rest) {
    if (rest < 10) parts.push(ONES[rest] ?? "");
    else if (rest < 20) parts.push(TEENS[rest - 10] ?? "");
    else {
      const o = rest % 10;
      const t = TENS[Math.floor(rest / 10)] ?? "";
      parts.push(o ? `${ONES[o]} و${t}` : t);
    }
  }
  return parts.join(" و");
}

const SCALES: [number, string, string, string][] = [
  [1e9, "مليار", "ملياران", "مليارات"],
  [1e6, "مليون", "مليونان", "ملايين"],
  [1e3, "ألف", "ألفان", "آلاف"],
];

/** Whole number in Arabic words: 1250 → «ألف ومائتان وخمسون». */
export function numberWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return "صفر";
  const parts: string[] = [];
  for (const [size, one, two, many] of SCALES) {
    const k = Math.floor(n / size);
    n %= size;
    if (!k) continue;
    if (k === 1) parts.push(one);
    else if (k === 2) parts.push(two);
    else if (k % 100 >= 3 && k % 100 <= 10) parts.push(`${below1000(k)} ${many}`);
    else parts.push(`${below1000(k)} ${one}`);
  }
  if (n) parts.push(below1000(n));
  return parts.join(" و");
}

const CURRENCY_WORDS: Record<string, [string, string]> = {
  EGP: ["جنيه مصري", "قرش"],
  USD: ["دولار أمريكي", "سنت"],
  EUR: ["يورو", "سنت"],
  SAR: ["ريال سعودي", "هللة"],
  AED: ["درهم إماراتي", "فلس"],
  KWD: ["دينار كويتي", "فلس"],
  GBP: ["جنيه إسترليني", "بنس"],
};

/** «فقط خمسة آلاف جنيه مصري و50 قرش لا غير» */
export function amountWords(value: number, currency: string): string {
  const [main, sub] = CURRENCY_WORDS[currency] ?? [currency, ""];
  const whole = Math.floor(Math.abs(value) + 1e-9);
  const fraction = Math.round((Math.abs(value) - whole) * 100);
  let s = `فقط ${numberWords(whole)} ${main}`;
  if (fraction > 0) s += ` و${numberWords(fraction)} ${sub || "من مائة"}`;
  return `${s} لا غير`;
}

// ------------------------------------------------------------------ WhatsApp
/** Phone → wa.me number (digits with country code). Egyptian mobiles 01xxxxxxxxx become 201xxxxxxxxx. */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^01\d{9}$/.test(d)) d = `2${d}`;
  d = d.replace(/\D/g, "");
  return d.length >= 8 && d.length <= 15 ? d : null;
}

export function waLink(phone: string | null | undefined, text: string): string {
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

const fmt = (v: number, cur: string) =>
  `${new Intl.NumberFormat("en-EG", { maximumFractionDigits: 2 }).format(v)} ${cur}`;

/** Message sent with a document. */
export function docMessage(
  kind: DocKind,
  b: BookingDetail,
  company: string,
  dateText: (d: string) => string,
  payment?: DetailPayment,
): string {
  const hello = `أهلاً ${b.customer.name}،`;
  const where =
    b.kind === "service"
      ? `${serviceName(b.service) || b.hotel.name} (${dateText(b.check_in)})`
      : `${b.hotel.name} من ${dateText(b.check_in)} إلى ${dateText(b.check_out)}`;
  const t = docTotals(b);
  const lines: string[] = [hello];
  if (kind === "voucher") {
    lines.push(`مرفق فاوتشر حجزك رقم ${b.ref}: ${where}.`);
    if (b.hotel_confirmation_no) lines.push(`رقم التأكيد: ${b.hotel_confirmation_no}`);
  } else if (kind === "quote") {
    lines.push(`مرفق عرض السعر لحجز ${b.ref}: ${where}.`, `الإجمالي: ${fmt(t.total, b.currency)}`);
  } else if (kind === "invoice") {
    lines.push(
      `مرفق بيان حساب حجز ${b.ref}: ${where}.`,
      `الإجمالي ${fmt(t.total, b.currency)} · المدفوع ${fmt(t.paid, b.currency)} · المتبقي ${fmt(t.remaining, b.currency)}`,
    );
  } else if (payment) {
    lines.push(
      `استلمنا ${fmt(Number(payment.amount), payment.currency)} على حجز ${b.ref} (إيصال ${payment.ref}). شكرًا لك.`,
    );
  }
  lines.push(`— ${company}`);
  return lines.join("\n");
}

/** ASCII file name for the PDF (browsers mangle Arabic names in downloads). */
export function docFileName(kind: DocKind, ref: string, extra = ""): string {
  const base = { voucher: "Voucher", quote: "Quote", invoice: "Statement-of-Account", receipt: "Receipt" }[kind];
  return `${base}-${[ref, extra].filter(Boolean).join("-")}.pdf`.replace(/[^A-Za-z0-9._-]+/g, "-");
}

// ------------------------------------------------------------------ the whole booking (group)
/** One booking of a group in a line's detail: «Steigenberger Aldau · 2–5 نوفمبر» or «طيران». */
export function bookingHeadline(b: BookingDetail): string {
  return b.kind === "service"
    ? `${serviceName(b.service) || b.hotel.name}`
    : `فندق ${b.hotel.name}`;
}

export type GroupLine = DocLine & { currency: string; ref: string };

/** Every priced line of every booking in the group, the booking named in the detail. */
const isHotel = (b: BookingDetail) =>
  b.kind === "hotel" || (b.kind === "service" && b.service?.kind === "hotel");

/** «من 3 ديسمبر لـ 6 ديسمبر» — a hotel period on the invoice when the booking has more than one. */
export function periodText(b: BookingDetail): string {
  const s = stayOf(b);
  return s.checkIn && s.checkOut ? `من ${dateAr(s.checkIn)} لـ ${dateAr(s.checkOut)}` : "";
}

export function groupLines(list: readonly BookingDetail[]): GroupLine[] {
  // several hotel periods in one booking (owner 2026-11-19): each hotel line carries its dates
  const periods = list.filter(isHotel).length > 1;
  return list.flatMap((b) => {
    const when = periods && isHotel(b) ? periodText(b) : "";
    return docLines(b).map((l) => ({
      ...l,
      description: l.description,
      detail: when && l.total >= 0 ? [when, l.detail].filter(Boolean).join(" · ") : l.detail,
      currency: b.currency,
      ref: b.ref,
    }));
  });
}

/** Totals per currency (a group may mix currencies). */
export function groupTotals(list: readonly BookingDetail[]) {
  const by = new Map<string, { total: number; paid: number; remaining: number }>();
  for (const b of list) {
    const t = docTotals(b);
    const g = by.get(b.currency) ?? { total: 0, paid: 0, remaining: 0 };
    g.total = Math.round((g.total + t.total) * 100) / 100;
    g.paid = Math.round((g.paid + t.paid) * 100) / 100;
    g.remaining = Math.round((g.remaining + t.remaining) * 100) / 100;
    by.set(b.currency, g);
  }
  return [...by.entries()].map(([currency, t]) => ({ currency, ...t }));
}

/** «R26-00481 + 2» — the document number of a group. */
export const groupRef = (list: readonly BookingDetail[]) =>
  list.length > 1 ? `${list[0]!.ref} + ${list.length - 1}` : (list[0]?.ref ?? "");

export function groupMessage(
  kind: "quote" | "invoice",
  list: readonly BookingDetail[],
  company: string,
): string {
  const b = list[0]!;
  const lines = [
    `أهلاً ${b.customer.name}،`,
    `مرفق ${kind === "quote" ? "عرض السعر" : "بيان الحساب"} لحجزك (${list.map((x) => x.ref).join("، ")}):`,
    ...list.map((x) => `• ${bookingHeadline(x)}`),
    ...groupTotals(list).map((t) =>
      kind === "quote"
        ? `الإجمالي: ${fmt(t.total, t.currency)}`
        : `الإجمالي ${fmt(t.total, t.currency)} · المدفوع ${fmt(t.paid, t.currency)} · المتبقي ${fmt(t.remaining, t.currency)}`,
    ),
    `— ${company}`,
  ];
  return lines.join("\n");
}

/** WhatsApp text with the trip voucher. */
export function voucherMessage(list: readonly BookingDetail[], company: string): string {
  const b = list[0]!;
  const ok = list.every(
    (x) => ["confirmed", "checked_in"].includes(x.stage) && !!x.hotel_confirmation_no,
  );
  return [
    `أهلاً ${b.customer.name}،`,
    `مرفق فاوتشر رحلتك (${list.map((x) => x.ref).join("، ")})${ok ? "" : " — لسه بنستنى تأكيد كل الخدمات"}.`,
    ...list.map((x) => `• ${bookingHeadline(x)}`),
    `— ${company}`,
  ].join("\n");
}
