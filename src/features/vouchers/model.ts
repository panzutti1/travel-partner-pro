// Official vouchers (owner, 2026-11-15): the shapes returned by public.voucher_* and the pure
// helpers the document, the dialog and the list share. A voucher never carries money.

export type VoucherKind =
  "hotel" | "transport" | "transfer" | "tour" | "activity" | "package" | "service";
export type VoucherStatus = "pending" | "confirmed" | "amended" | "cancelled";
export type Lang = "ar" | "en";

export type VGuest = {
  name: string;
  type: string;
  age: number | null;
  room: string | null;
  room_code: string | null;
  room_no: number | null;
};
export type VRoom = {
  code: string;
  name: string;
  qty: number;
  occupancy: number;
  guest_names: (string | null)[] | null;
  guest_notes: (string | null)[] | null;
  child_ages: unknown;
};
export type VHotel = {
  name: string;
  address: string;
  phone: string;
  city: string;
  stars: number | null;
  check_in_time: string;
  check_out_time: string;
};
export type VService = {
  title: string;
  date: string | null;
  persons: number | null;
  names: (string | null)[] | null;
  details: Record<string, unknown>;
  provider: { name: string; phone: string | null } | null;
};
/** One booking line as the voucher sees it (ops_private.voucher_data). */
export type VLine = {
  reservation_id: string;
  ref: string;
  booking_kind: "hotel" | "service";
  service_kind: string;
  stage: string;
  lead_guest: string;
  customer: { name: string; phone: string; individual: boolean };
  adults: number;
  children: number;
  child_ages: number[];
  guests: VGuest[];
  confirmation_no: string;
  start: string | null;
  end: string | null;
  nights: number;
  meal_plan: string;
  hotel: VHotel | null;
  rooms: VRoom[];
  rooms_text: string;
  included: string[];
  service: VService | null;
};
export type VGroup = { group_id: string; services: VLine[] };

export type VExtras = {
  nationality?: string;
  special_requests?: string;
  instructions?: string;
  meeting_point?: string;
  vehicle?: string;
  luggage?: string;
  duration?: string;
  start_time?: string;
  included?: string;
  excluded?: string;
  guide?: string;
  show_phone?: boolean;
  terms_override?: Terms;
};

export const TERM_KEYS = [
  "cancellation",
  "amendment",
  "no_show",
  "refund",
  "checkin",
  "identification",
  "provider",
  "emergency",
  "general",
] as const;
export type TermKey = (typeof TERM_KEYS)[number];
export type Terms = Partial<Record<TermKey, string>>;

export type VEvent = { event: string; note: string; at: string; by: string | null };
export type Voucher = {
  id: string | null;
  number: string;
  version: number;
  reservation_id?: string | null;
  group_id?: string | null;
  /** a booking of the trip (opens a whole-trip voucher) */
  anchor_id?: string | null;
  kind: VoucherKind;
  status: VoucherStatus;
  lang: Lang;
  token: string;
  is_current: boolean;
  auto?: boolean;
  issued_at: string;
  issued_by?: string | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  extras: VExtras;
  terms: Terms;
  ref?: string;
  lead_guest?: string;
  title?: string;
  start?: string | null;
  end?: string | null;
  outdated?: boolean;
  events: VEvent[];
  data?: VLine | VGroup;
};
export type VoucherList = {
  can_issue: boolean;
  default_kind: VoucherKind;
  default_lang: Lang;
  has_trip: boolean;
  service: Voucher[];
  trip: Voucher[];
};

export const isGroup = (d: VLine | VGroup | undefined): d is VGroup =>
  !!d && Array.isArray((d as VGroup).services);
export const linesOf = (v: Pick<Voucher, "data">): VLine[] =>
  !v.data ? [] : isGroup(v.data) ? v.data.services : [v.data];

// ---------------------------------------------------------------------------------------------
// words

type Pair = { ar: string; en: string };
const p = (ar: string, en: string): Pair => ({ ar, en });

export const KIND_TITLE: Record<VoucherKind, Pair> = {
  hotel: p("فاوتشر إقامة فندقية", "Hotel Accommodation Voucher"),
  transport: p("فاوتشر نقل", "Transportation Voucher"),
  transfer: p("فاوتشر استقبال وتوصيل مطار", "Airport Transfer Voucher"),
  tour: p("فاوتشر رحلة سياحية", "Tour & Excursion Voucher"),
  activity: p("فاوتشر نشاط وفعالية", "Activity & Event Voucher"),
  package: p("فاوتشر الرحلة الكاملة", "Travel Package Voucher"),
  service: p("فاوتشر خدمة", "Service Voucher"),
};
/** short names for menus */
export const KIND_SHORT: Record<VoucherKind, string> = {
  hotel: "إقامة فندقية",
  transport: "نقل",
  transfer: "استقبال مطار",
  tour: "رحلة سياحية",
  activity: "نشاط / فعالية",
  package: "الرحلة الكاملة",
  service: "خدمة عامة",
};

export const STATUS: Record<VoucherStatus, Pair & { tone: string }> = {
  confirmed: { ...p("مؤكد", "Confirmed"), tone: "#1E6B45" },
  amended: { ...p("معدّل — مؤكد", "Amended"), tone: "#1D4E89" },
  pending: { ...p("تحت التأكيد", "Pending"), tone: "#9A5B0E" },
  cancelled: { ...p("ملغي", "Cancelled"), tone: "#A12A2A" },
};

export const TERM_TITLE: Record<TermKey, Pair> = {
  cancellation: p("سياسة الإلغاء", "Cancellation policy"),
  amendment: p("سياسة التعديل", "Amendment policy"),
  no_show: p("عدم الحضور", "No-show policy"),
  refund: p("الاسترداد", "Refund conditions"),
  checkin: p("الدخول والخروج", "Check-in requirements"),
  identification: p("إثبات الشخصية", "Identification"),
  provider: p("تعليمات لمقدم الخدمة", "Service provider instructions"),
  emergency: p("الطوارئ", "Emergency contact"),
  general: p("شروط عامة", "General terms"),
};

const LABELS = {
  voucherNo: p("رقم الفاوتشر", "Voucher No."),
  bookingRef: p("رقم الحجز", "Booking Ref."),
  issued: p("تاريخ الإصدار", "Issued"),
  confirmation: p("رقم التأكيد", "Confirmation No."),
  revision: p("نسخة", "Rev."),
  guestInfo: p("بيانات الضيوف", "Guest Information"),
  leadGuest: p("اسم العميل", "Customer name"),
  client: p("حجز تابع لـ", "Booked for"),
  nationality: p("الجنسية", "Nationality"),
  adults: p("بالغين", "Adults"),
  children: p("أطفال", "Children"),
  ages: p("الأعمار", "Ages"),
  totalGuests: p("إجمالي الضيوف", "Total guests"),
  contact: p("رقم التواصل", "Contact number"),
  hotel: p("الفندق", "Hotel"),
  address: p("العنوان", "Address"),
  phone: p("تليفون", "Telephone"),
  checkIn: p("الدخول", "Check-in"),
  checkOut: p("الخروج", "Check-out"),
  nights: p("الليالي", "Nights"),
  rooms: p("الغرف", "Rooms"),
  roomType: p("نوع الغرفة", "Room type"),
  board: p("الوجبات", "Board basis"),
  occupancy: p("الإشغال", "Occupancy"),
  guests: p("الضيوف", "Guests"),
  notes: p("ملاحظات", "Notes"),
  roomAllocation: p("توزيع الغرف", "Room allocation"),
  included: p("الخدمات المشمولة", "Included services"),
  excluded: p("غير مشمول", "Excluded services"),
  specialRequests: p("طلبات خاصة", "Special requests"),
  instructions: p("تعليمات مهمة", "Important instructions"),
  hotelInstructions: p("تعليمات الفندق", "Hotel instructions"),
  pickup: p("مكان التحرك", "Departure point"),
  dropoff: p("مكان الوصول", "Arrival point"),
  pickupTime: p("ميعاد التحرك", "Departure date & time"),
  returnTrip: p("رحلة العودة", "Return"),
  vehicle: p("نوع السيارة", "Vehicle"),
  driver: p("السائق", "Driver"),
  serviceClass: p("الدرجة", "Class"),
  supervisor: p("تليفون المسؤول", "Supervisor phone"),
  passengers: p("عدد الركاب", "Passengers"),
  luggage: p("الشنط المسموحة", "Luggage allowance"),
  flight: p("رقم الرحلة", "Flight No."),
  provider: p("مقدم الخدمة / السائق", "Driver / Supplier"),
  operator: p("المرشد / المنظم", "Guide / Operator"),
  meetingPoint: p("نقطة التجمع", "Meeting point"),
  service: p("الخدمة", "Service"),
  serviceDate: p("التاريخ", "Service date"),
  startTime: p("ميعاد البدء", "Starting time"),
  duration: p("المدة", "Duration"),
  participants: p("عدد المشاركين", "Participants"),
  tripPlace: p("مكان الرحلة", "Destination"),
  tripAbout: p("عن الرحلة", "About the trip"),
  backTime: p("ميعاد الرجوع", "Return time"),
  names: p("الأسماء", "Names"),
  details: p("التفاصيل", "Details"),
  terms: p("الشروط والأحكام", "Terms & Conditions"),
  emergency: p("للطوارئ على مدار الساعة", "24/7 emergency"),
  verify: p("امسح الكود للتأكد من صحة الفاوتشر", "Scan to verify this voucher"),
  page: p("صفحة", "Page"),
  of: p("من", "of"),
  issuedBy: p("أصدره", "Issued by"),
  replaces: p("يلغي النسخ السابقة من نفس الرقم", "Supersedes earlier revisions of this number"),
  cancelledNote: p(
    "هذا الفاوتشر ملغي ولا يُعمل به",
    "This voucher has been cancelled and is not valid",
  ),
  pendingNote: p(
    "الخدمة لسه تحت التأكيد من مقدم الخدمة",
    "Awaiting confirmation from the service provider",
  ),
  services: p("الخدمات", "Services"),
  continued: p("تابع", "continued"),
  stars: p("نجوم", "stars"),
  room: p("غرفة", "Room"),
  draft: p("مسودة — لم يصدر بعد", "Draft — not issued"),
  trip: p("رحلة", "Trip"),
  oneWay: p("ذهاب فقط", "One way"),
  roundTrip: p("ذهاب وعودة", "Round trip"),
} as const;
export type LabelKey = keyof typeof LABELS;
export const label = (k: LabelKey, lang: Lang) => LABELS[k][lang];
export const pick = (x: Pair, lang: Lang) => x[lang];

const BOARD: Record<string, Pair> = {
  RO: p("إقامة فقط", "Room Only"),
  BB: p("إفطار", "Bed & Breakfast"),
  HB: p("نصف إقامة", "Half Board"),
  FB: p("إقامة كاملة", "Full Board"),
  AI: p("شامل كليًا", "All Inclusive"),
  UAI: p("شامل كليًا ألترا", "Ultra All Inclusive"),
  SC: p("بدون وجبات", "Self Catering"),
};
export function boardText(code: string, lang: Lang): string {
  const c = (code || "").trim().toUpperCase();
  if (!c) return "—";
  const b = BOARD[c];
  return b ? `${b[lang]} (${c})` : code;
}

const ROOM_EN: Record<string, string> = {
  SGL: "Single",
  DBL: "Double",
  TWN: "Twin",
  TBL: "Triple",
  TRP: "Triple",
  QUAD: "Quadruple",
  FAM: "Family Room",
  SUITE: "Suite",
  SEADABL: "Double Sea View",
};
export function roomName(r: { code?: string | null; name?: string | null }, lang: Lang): string {
  if (lang === "en" && r.code && ROOM_EN[r.code.toUpperCase()])
    return ROOM_EN[r.code.toUpperCase()]!;
  return r.name || r.code || "—";
}

const DIGITS = new Intl.NumberFormat("en-US");
export const num = (n: number | null | undefined) => (n == null ? "—" : DIGITS.format(n));

export function dateText(d: string | null | undefined, lang: Lang, withDay = true): string {
  if (!d) return "—";
  const x = new Date(`${d.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(x.getTime())) return d;
  return x.toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    weekday: withDay ? "short" : undefined,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
export function dateTimeText(iso: string, lang: Lang): string {
  const x = new Date(iso);
  if (Number.isNaN(x.getTime())) return iso;
  return x.toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Cairo",
  });
}

/** Room-by-room allocation: one row per room unit with its guests and notes. */
export type RoomRow = { no: number; room: string; guests: string; notes: string; kids: number[] };
export function roomRows(rooms: readonly VRoom[], lang: Lang): RoomRow[] {
  const out: RoomRow[] = [];
  let no = 0;
  for (const r of rooms) {
    const ages = Array.isArray(r.child_ages) ? (r.child_ages as unknown[]) : [];
    for (let i = 0; i < Math.max(1, r.qty); i++) {
      no++;
      const kids = Array.isArray(ages[i])
        ? (ages[i] as unknown[]).map(Number).filter((n) => !Number.isNaN(n))
        : [];
      out.push({
        no,
        room: roomName(r, lang),
        guests: (r.guest_names?.[i] ?? "").trim(),
        notes: (r.guest_notes?.[i] ?? "").trim(),
        kids,
      });
    }
  }
  return out;
}

export function roomsCount(rooms: readonly VRoom[]): number {
  return rooms.reduce((s, r) => s + Math.max(0, r.qty), 0);
}

/** «2 × Double + 1 × Triple» */
export function roomsSummary(line: Pick<VLine, "rooms" | "rooms_text">, lang: Lang): string {
  if (!line.rooms.length) return line.rooms_text || "—";
  return line.rooms.map((r) => `${r.qty} × ${roomName(r, lang)}`).join(" + ");
}

export function guestTotals(lines: readonly VLine[]) {
  const adults = lines.reduce((m, l) => Math.max(m, l.adults), 0);
  const children = lines.reduce((m, l) => Math.max(m, l.children), 0);
  const ages = lines.find((l) => l.child_ages.length)?.child_ages ?? [];
  return { adults, children, ages, total: adults + children };
}

/** Names on a service (tickets, seats, applicants), without blanks. */
export function serviceNames(line: VLine): string[] {
  const fromService = (line.service?.names ?? []).map((n) => (n ?? "").trim()).filter(Boolean);
  if (fromService.length) return fromService;
  return line.guests.map((g) => g.name.trim()).filter(Boolean);
}

/** Every guest name across rooms / services, once each. */
export function allNames(lines: readonly VLine[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (n: string) => {
    const k = n.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  };
  for (const l of lines) {
    for (const g of l.guests) add(g.name);
    for (const r of l.rooms)
      for (const n of r.guest_names ?? []) for (const x of (n ?? "").split("+")) add(x);
    for (const n of l.service?.names ?? []) add(n ?? "");
  }
  return out;
}

// labels for the service details we show (everything else is left out on purpose)
const DETAIL: Record<string, Pair> = {
  from: p("من", "From"),
  to: p("إلى", "To"),
  trip: p("نوع الرحلة", "Trip"),
  date: p("التاريخ", "Date"),
  time: p("الميعاد", "Time"),
  return_date: p("تاريخ العودة", "Return date"),
  go_place: p("مكان التحرك (ذهاب)", "Departure point (outbound)"),
  go_time: p("ميعاد التحرك (ذهاب)", "Departure time (outbound)"),
  go_arrive: p("مكان الوصول (ذهاب)", "Arrival point (outbound)"),
  back_place: p("مكان التحرك (عودة)", "Departure point (return)"),
  back_time: p("ميعاد التحرك (عودة)", "Departure time (return)"),
  back_arrive: p("مكان الوصول (عودة)", "Arrival point (return)"),
  seats: p("عدد المقاعد", "Seats"),
  airline: p("شركة الطيران", "Airline"),
  flight_no: p("رقم الرحلة", "Flight No."),
  arrival_time: p("ميعاد الوصول", "Arrival time"),
  return_airline: p("طيران العودة", "Return airline"),
  return_flight_no: p("رحلة العودة", "Return flight No."),
  return_time: p("ميعاد العودة", "Return time"),
  return_arrival_time: p("وصول العودة", "Return arrival"),
  class: p("الدرجة", "Class"),
  baggage: p("الشنط", "Baggage"),
  pnr: p("PNR", "PNR"),
  country: p("الدولة", "Country"),
  visa_type: p("نوع التأشيرة", "Visa type"),
  entries: p("عدد الدخول", "Entries"),
  processing: p("مدة الاستخراج", "Processing"),
  duration: p("المدة", "Duration"),
  stay: p("مدة الإقامة", "Length of stay"),
  ready_date: p("ميعاد الاستلام", "Ready on"),
  papers: p("الأوراق المطلوبة", "Required documents"),
  papers_note: p("ملاحظة الأوراق", "Documents note"),
  program: p("البرنامج", "Programme"),
  option: p("الاختيار", "Option"),
  route: p("خط السير", "Route"),
  days: p("الأيام", "Days"),
  nights: p("الليالي", "Nights"),
  hotels: p("الفنادق", "Hotels"),
  rooms: p("الغرف", "Rooms"),
  meal_plan: p("الوجبات", "Board"),
  city: p("المدينة", "City"),
  address: p("العنوان", "Address"),
  hotel_name: p("الفندق", "Hotel"),
  check_in: p("الدخول", "Check-in"),
  check_out: p("الخروج", "Check-out"),
};
const DATE_KEYS = new Set(["date", "return_date", "ready_date", "check_in", "check_out"]);
const SKIP_KEYS = new Set(["room_lines"]);

function flat(v: unknown, lang: Lang): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v))
    return v
      .map((x) => flat(x, lang))
      .filter(Boolean)
      .join(lang === "ar" ? "، " : ", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const name = o["name"] ?? o["hotel"] ?? o["city"];
    if (typeof name === "string") {
      const extra = [
        o["city"] !== name ? o["city"] : null,
        o["nights"] ? `${o["nights"]}` : null,
      ].filter(Boolean);
      return extra.length ? `${name} (${extra.join(" · ")})` : name;
    }
  }
  return "";
}

/** Service details as label → value rows, in a stable order, only what a voucher may show. */
export function detailRows(
  details: Record<string, unknown>,
  lang: Lang,
  skip: readonly string[] = [],
): [string, string][] {
  const out: [string, string][] = [];
  const keys = Object.keys(details).sort((a, b) => {
    const ia = Object.keys(DETAIL).indexOf(a);
    const ib = Object.keys(DETAIL).indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  for (const k of keys) {
    if (SKIP_KEYS.has(k) || skip.includes(k) || !DETAIL[k]) continue;
    let v = flat(details[k], lang);
    if (!v) continue;
    if (DATE_KEYS.has(k)) v = dateText(v, lang);
    if (k === "trip")
      v =
        v === "round"
          ? label("roundTrip", lang)
          : v === "one_way" || v === "oneway"
            ? label("oneWay", lang)
            : v;
    if (k === "papers")
      v = v
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean)
        .join(lang === "ar" ? "، " : ", ");
    out.push([DETAIL[k]![lang], v]);
  }
  return out;
}

export const str = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";

/** Where the QR points: the public check page of this exact version. */
export const verifyUrl = (
  token: string,
  origin = typeof window !== "undefined" ? window.location.origin : "",
) => (token ? `${origin}/v/${token}` : "");

export const voucherNumber = (v: Pick<Voucher, "number" | "version">, lang: Lang) =>
  v.number
    ? v.version > 1
      ? `${v.number} · ${label("revision", lang)} ${v.version}`
      : v.number
    : "—";

export function voucherFileName(v: Pick<Voucher, "number" | "version" | "lead_guest">): string {
  const who = (v.lead_guest ?? "").replace(/[\\/:*?"<>|]+/g, " ").trim();
  const no = v.number || "draft";
  return `Voucher ${no}${v.version > 1 ? `-R${v.version}` : ""}${who ? ` - ${who}` : ""}.pdf`;
}

export function voucherMessage(v: Voucher, company: string): string {
  const lines = linesOf(v);
  const what =
    v.title ||
    lines
      .map((l) => l.hotel?.name ?? l.service?.title ?? "")
      .filter(Boolean)
      .join(" · ");
  const when = v.start
    ? `${dateText(v.start, v.lang, false)}${v.end && v.end !== v.start ? ` → ${dateText(v.end, v.lang, false)}` : ""}`
    : "";
  if (v.lang === "en")
    return [
      `Dear ${v.lead_guest ?? "guest"},`,
      `Please find attached your ${KIND_TITLE[v.kind].en.toLowerCase()} ${voucherNumber(v, "en")}${what ? ` for ${what}` : ""}${when ? ` (${when})` : ""}.`,
      `Kindly present it upon arrival.`,
      company,
    ].join("\n");
  return [
    `أهلاً ${v.lead_guest ?? ""}،`,
    `مرفق ${KIND_TITLE[v.kind].ar} رقم ${voucherNumber(v, "ar")}${what ? ` — ${what}` : ""}${when ? ` (${when})` : ""}.`,
    `برجاء تقديمه عند الوصول.`,
    company,
  ].join("\n");
}

export const EVENT_TEXT: Record<string, string> = {
  issued: "اتصدر",
  reissued: "نسخة جديدة",
  cancelled: "اتلغى",
  pdf: "اتنزل PDF",
  print: "اتطبع",
  whatsapp: "اتبعت واتساب",
  copy_link: "اتنسخ رابط التحقق",
};

/** Which voucher kinds an agent may pick for a booking line. */
export function kindChoices(defaultKind: VoucherKind): VoucherKind[] {
  if (defaultKind === "hotel") return ["hotel"];
  if (defaultKind === "transport" || defaultKind === "transfer") return ["transport", "transfer"];
  return ["service", "tour", "activity", "transfer", "transport"];
}

/** Extra fields that make sense for a kind (the form shows only these). */
export const EXTRA_FIELDS: Record<VoucherKind, (keyof VExtras)[]> = {
  hotel: ["nationality", "special_requests", "instructions"],
  transport: [
    "nationality",
    "meeting_point",
    "vehicle",
    "luggage",
    "special_requests",
    "instructions",
  ],
  transfer: [
    "nationality",
    "meeting_point",
    "vehicle",
    "luggage",
    "special_requests",
    "instructions",
  ],
  tour: [
    "nationality",
    "meeting_point",
    "start_time",
    "duration",
    "guide",
    "included",
    "excluded",
    "instructions",
  ],
  activity: [
    "nationality",
    "meeting_point",
    "start_time",
    "duration",
    "guide",
    "included",
    "excluded",
    "instructions",
  ],
  package: ["nationality", "special_requests", "instructions"],
  service: ["nationality", "special_requests", "instructions"],
};
export const EXTRA_LABEL: Record<
  Exclude<keyof VExtras, "show_phone" | "terms_override">,
  string
> = {
  nationality: "الجنسية",
  special_requests: "طلبات خاصة",
  instructions: "تعليمات مهمة",
  meeting_point: "نقطة التجمع",
  vehicle: "نوع العربية",
  luggage: "الشنط المسموحة",
  duration: "المدة",
  start_time: "ميعاد البدء",
  included: "المشمول",
  excluded: "غير المشمول",
  guide: "المرشد / المنظم",
};
