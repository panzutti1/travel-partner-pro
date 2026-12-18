// Pure helpers for hotel bookings (labels, sections, totals). The server is the source of truth.

/** Sections of the booking pipeline as returned by hotel_booking_board.section. */
export const SECTIONS = {
  price: {
    label: "مستني موافقة المدير",
    hint: "اتباع بأقل من الحد الأدنى أو التكلفة — مستني موافقة المدير العام قبل ما يتبعت للمورد",
  },
  awaiting: { label: "انتظار التأكيد", hint: "أكمل أسماء المستلمين وسجّل الدفع ثم أرسل للفندق" },
  hotel: { label: "تأكيد من الفندق", hint: "بانتظار رقم تأكيد الفندق" },
  collect: { label: "مطلوب تحصيل", hint: "مؤكد والعميل لسه عليه فلوس" },
  confirmed: { label: "حجز مؤكد", hint: "مدفوع بالكامل حتى يوم الوصول" },
  checkin: { label: "تسكين", hint: "يوم الوصول: أكد أن الغرف المتفق عليها تم تسكينها" },
  refund: { label: "مطلوب رد للعميل", hint: "بعد التسكين: العميل دفع أكثر من المستحق" },
  done: { label: "حجز مكتمل", hint: "تم التسكين والحساب مسدد بالكامل — لا تعديل" },
} as const;
export type SectionKey = keyof typeof SECTIONS;

/** The booking process as one list for every kind (hotels and services), under «إنشاء حجز». */
export const PROCESS: Record<SectionKey, { label: string; hint: string }> = {
  price: {
    label: "مستني موافقة المدير",
    hint: "اتباع بأقل من الحد الأدنى أو من التكلفة — مش هيتبعت للمورد غير لما المدير العام يوافق. لو رفض عدّل السعر أو اطلب الموافقة تاني.",
  },
  awaiting: {
    label: "لسه ماتبعتش للمورد",
    hint: "الحجز بيتبعت للفندق أو المورد على طول مع إنشائه — لو حجز فضل هنا ابعته من ملفه.",
  },
  hotel: {
    label: "مستني المورد",
    hint: "الحجز اتبعت للفندق أو المورد — أكّد أول ما يرد (رقم التأكيد اختياري ويتضاف بعدين).",
  },
  collect: {
    label: "مطلوب تحصيل",
    hint: "اتأكد من المورد والعميل لسه عليه باقي — حصّل قبل الوصول.",
  },
  confirmed: { label: "مؤكد", hint: "اتأكد واتدفع بالكامل — مستني يوم الوصول أو الخدمة." },
  checkin: {
    label: "وصول / تنفيذ",
    hint: "النهارده يوم الوصول أو الخدمة: أكد التسكين أو تنفيذ الخدمة.",
  },
  refund: { label: "مطلوب رد للعميل", hint: "العميل دفع أكتر من المستحق بعد التنفيذ." },
  done: { label: "مكتملة", hint: "اتنفذت واتدفعت بالكامل — لا تعديل." },
};
export const SECTION_ORDER: SectionKey[] = [
  "price",
  "awaiting",
  "hotel",
  "collect",
  "confirmed",
  "checkin",
  "refund",
  "done",
];

/** Tab of a board section (cancelled bookings have no tab). */
export function tabOf(section: string): SectionKey | "cancelled" {
  if (section === "cancelled") return "cancelled";
  return (section in SECTIONS ? section : "awaiting") as SectionKey;
}

export const STAGE_LABEL: Record<string, string> = {
  awaiting: "لسه ماتبعتش للمورد",
  hotel_confirmation: "تأكيد من الفندق",
  confirmed: "مؤكد من الفندق",
  checked_in: "تم التسكين",
  cancelled: "ملغى",
};

/** Old log notes written before «حجز مبدئي» was removed read in today's words. */
export const eventNote = (r: string | null | undefined) =>
  (r ?? "").replace("حجز مباشر — من غير حجز مبدئي", "اتبعت للمورد مع إنشاء الحجز");

export const EVENT_TEXT: Record<string, string> = {
  no_show: "لم يسكن (بلاغ من الفندق / المورد)",
  no_show_cleared: "اتشالت علامة «لم يسكن»",
  helper_added: "اتضاف موظف يتابع الحجز",
  helper_removed: "اتشال موظف من متابعة الحجز",
  reassigned: "اتنقل الحجز لموظف تاني",
  booking_people_set: "اتغيّر اللي باع / اللي جاب الحجز",
  created: "إنشاء الحجز",
  hotel_booking_created: "إنشاء حجز الفندق",
  submitted: "إرسال الحجز",
  stay_added: "إضافة الإقامة",
  rooms_changed: "تعديل الغرف",
  guest_names_saved: "حفظ أسماء المستلمين",
  rooming_list_imported: "رفع شيت المستلمين",
  supplier_due_set: "تعديل ميعاد الدفع للمورد",
  supplier_changed: "اتغيّر مورد الخدمة",
  payment_allocated: "تسجيل دفعة",
  balance_used: "اتخصم من رصيد العميل",
  supplier_collect_set: "اتعدّل مبلغ التحصيل عند المورد",
  supplier_collected: "اتسجل التحصيل عند المورد",
  payment_released: "فك تخصيص دفعة",
  sent_to_hotel: "إرسال للفندق",
  line_confirmed: "تأكيد من الفندق",
  status_confirmed: "الحجز مؤكد",
  checked_in: "تأكيد التسكين",
  refund_paid: "رد مبلغ للعميل",
  refund_requested: "طلب رد فلوس للعميل",
  refund_netted: "فلوس راجعة للعميل اتخصمت من مديونيته",
  transfer_confirmed: "الحسابات أكدت وصول التحويل",
  transfer_rejected: "الحسابات: التحويل لم يصل (أُلغي المبلغ)",
  sell_agreed: "سعر البيع المتفق مع العميل",
  cancelled: "إلغاء الحجز",
  credit_approved: "الحسابات وافقت على تجاوز الحد الائتماني",
  sent_to_supplier: "إرسال للمورد",
  service_done: "تأكيد تنفيذ الخدمة",
  service_booking_created: "إنشاء حجز الخدمة",
  service_repriced: "تعديل سعر الخدمة",
  service_updated: "تعديل تفاصيل الخدمة",
  extra_added: "إضافة خدمة",
  customer_due_set: "اتحدد ميعاد دفع الباقي على العميل",
  installments_set: "اتحددت دفعات العميل",
  payment_plan: "اتعدّلت طريقة دفع العميل",
  payment_recorded: "اتسجلت دفعة",
  payment_verified: "الدفعة اتأكدت",
  payment_rejected: "الدفعة اترفضت",
  hotel_confirmed: "تأكيد من الفندق",
  hotel_amended: "تعديل الفندق",
  hotel_switched: "تغيير الفندق",
  sell_amended: "تعديل سعر البيع",
  cost_recorded: "اتسجلت التكلفة",
  confirmation_no_set: "اتسجل رقم التأكيد",
  room_info_saved: "حفظ بيانات الغرف",
  room_moved: "نقل غرفة",
  room_extended: "تمديد غرفة",
  units_removed: "اتشالت غرف",
  guest_removed: "اتشال اسم",
  service_added: "إضافة خدمة",
  service_return_done: "رجوع الخدمة اتنفذ",
  checked_out: "مغادرة",
  completed: "الحجز اكتمل",
  cancel_settled: "تسوية الإلغاء",
  date_change_requested: "طلب تغيير تواريخ",
  date_change_approved: "الموافقة على تغيير التواريخ",
  date_change_rejected: "رفض تغيير التواريخ",
  early_exit_requested: "طلب خروج بدري",
  early_exit_approved: "الموافقة على الخروج البدري",
  early_exit_rejected: "رفض الخروج البدري",
  rooms_noshow_requested: "طلب غرف ما سكنتش",
  rooms_noshow_approved: "الموافقة على غرف ما سكنتش",
  rooms_noshow_rejected: "رفض غرف ما سكنتش",
  price_approval_requested: "طلب موافقة على السعر",
  price_approval_withdrawn: "سحب طلب الموافقة على السعر",
  price_exception_approved: "المدير وافق على السعر",
  price_exception_declined: "المدير رفض السعر",
  price_rejected: "السعر اترفض",
  price_restored: "السعر رجع زي ما كان",
  credit_override_approved: "الموافقة على تجاوز حد الكريديت",
  supplier_collect_recorded: "اتسجل التحصيل عند المورد",
  supplier_collect_short: "العميل دفع عند المورد أقل من المتفق — الباقي عليه لينا",
  price_hold_money: "فلوس اتحجزت على الحجز لحد قرار المدير العام",
  price_hold_applied: "الفلوس المحجوزة اتخصمت على الحجز",
  price_hold_released: "الفلوس المحجوزة بقت رصيد للعميل",
  supplier_answered: "المورد رد",
  deposit_requested: "طلب تحويل للمورد",
  deposit_paid: "اتحول للمورد",
  deposit_refunded: "المورد رجّع الفلوس",
  fx_converted: "تحويل عملة",
  document_removed: "اتشال مستند",
  wht_applied: "خصم 3% للمورد",
  wht_removed: "اتشال خصم الـ 3%",
  wht_resized: "اتعدّل خصم الـ 3%",
  wht_payment_released: "فك دفعة بسبب خصم الـ 3%",
  cust_wht_applied: "العميل خصم 3% ضريبة",
  checkin_exception_requested: "طلب استثناء للتسكين",
  checkin_exception: "استثناء للتسكين",
  checkin_exception_revoked: "إلغاء استثناء التسكين",
  checkin_exception_withdrawn: "سحب طلب استثناء التسكين",
  cheques_registered: "تسجيل شيكات",
  cheque_cleared: "الشيك اتصرف",
  cheque_bounced: "الشيك ارتد",
};

/** Names array sized to the number of rooms (extra entries dropped, missing ones empty). */
export function fitNames(names: readonly string[] | undefined, qty: number): string[] {
  const n = Math.max(0, Math.floor(qty));
  return Array.from({ length: n }, (_, i) => names?.[i] ?? "");
}

export function namesComplete(lines: { qty: number; guest_names: readonly string[] }[]): boolean {
  return lines.every(
    (l) =>
      l.qty === 0 ||
      (l.guest_names.length >= l.qty &&
        l.guest_names.slice(0, l.qty).every((n) => n.trim() !== "")),
  );
}

/** Total of a booking from per-room totals of a quote (price for all nights of one room). */
export function bookingTotal(lines: { qty: number; unitTotal: number | null }[]): number {
  return (
    Math.round(lines.reduce((s, l) => s + (l.unitTotal ?? 0) * Math.max(0, l.qty), 0) * 100) / 100
  );
}

export function roomsText(rooms: readonly { name: string; qty: number }[]): string {
  return rooms.map((r) => `${r.qty} × ${r.name}`).join(" · ");
}

/** Accounts of type cashbox take cash + receiver name; everything else needs a transfer number. */
export function paymentKind(accountKind: string | null | undefined): "cash" | "transfer" {
  return accountKind === "cashbox" ? "cash" : "transfer";
}

export function daysUntil(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export function arrivalText(today: string, checkIn: string): string {
  const d = daysUntil(today, checkIn);
  if (d === 0) return "الوصول اليوم";
  if (d === 1) return "الوصول غدًا";
  if (d > 1) return `الوصول بعد ${d} يوم`;
  return `وصل منذ ${-d} يوم`;
}

// ------------------------------------------------------------------ hotel vs service wording
export type BookingKindWord = "hotel" | "service";

/** Section label for the hotel page or the «حجوزات أخرى» page. */
export function sectionLabel(key: SectionKey, kind: BookingKindWord): string {
  if (kind === "service") {
    if (key === "hotel") return "تأكيد من المورد";
    if (key === "checkin") return "تنفيذ الخدمة";
  }
  return SECTIONS[key].label;
}
export function sectionHint(key: SectionKey, kind: BookingKindWord): string {
  if (kind === "service") {
    if (key === "awaiting") return "سجّل الدفع ثم أرسل للمورد (عملاء الكريديت يُرسلون تلقائيًا)";
    if (key === "hotel") return "بانتظار رقم/مرجع تأكيد المورد";
    if (key === "confirmed") return "مدفوع بالكامل حتى يوم الخدمة";
    if (key === "checkin") return "يوم الخدمة: أكد أن الخدمة تمت كما اتفقنا";
    if (key === "refund") return "بعد التنفيذ: العميل دفع أكثر من المستحق";
    if (key === "done") return "تم تنفيذ الخدمة والحساب مسدد بالكامل — لا تعديل";
  }
  return SECTIONS[key].hint;
}

export function kindWords(kind: BookingKindWord) {
  return kind === "service"
    ? {
        party: "المورد",
        toParty: "للمورد",
        confirmStage: "تأكيد من المورد",
        confirmNo: "رقم/مرجع تأكيد المورد",
        doneStep: "تنفيذ الخدمة",
        doneAction: "تأكيد تنفيذ الخدمة",
        doneDone: "تم تنفيذ الخدمة",
        dayWord: "يوم الخدمة",
      }
    : {
        party: "الفندق",
        toParty: "للفندق",
        confirmStage: "تأكيد من الفندق",
        confirmNo: "رقم تأكيد الفندق",
        doneStep: "تسكين",
        doneAction: "تأكيد التسكين",
        doneDone: "تم التسكين",
        dayWord: "يوم الوصول",
      };
}

// ------------------------------------------------------------------ services
export const SERVICE_KINDS = {
  flight: "طيران",
  hajj: "حج",
  umrah: "عمرة",
  visa: "تأشيرات",
  transport: "نقل",
  daytrip: "رحلات اليوم",
  hotel: "فندق خارجي",
  other: "خدمات أخرى",
} as const;
export type ServiceKindKey = keyof typeof SERVICE_KINDS;
export const SERVICE_KIND_ORDER: ServiceKindKey[] = [
  "flight",
  "hajj",
  "umrah",
  "visa",
  "transport",
  "daytrip",
  "other",
];

export type ServiceField = {
  key: string;
  label: string;
  type?: "text" | "time" | "date";
  ltr?: boolean;
};
/** Details the booking agent fills for each kind of service (stored as booking details). */
export const SERVICE_FIELDS: Record<ServiceKindKey, ServiceField[]> = {
  flight: [
    { key: "from", label: "من (مطار/مدينة)" },
    { key: "to", label: "إلى" },
    { key: "airline", label: "شركة الطيران" },
    { key: "flight_no", label: "رقم الرحلة", ltr: true },
    { key: "time", label: "ساعة الإقلاع", type: "time", ltr: true },
    { key: "return_date", label: "تاريخ العودة (إن وجد)", type: "date", ltr: true },
    { key: "class", label: "الدرجة" },
  ],
  hajj: [
    { key: "program", label: "البرنامج" },
    { key: "return_date", label: "تاريخ العودة", type: "date", ltr: true },
    { key: "makkah_hotel", label: "فندق مكة" },
    { key: "madinah_hotel", label: "فندق المدينة" },
    { key: "room", label: "نوع الغرفة" },
  ],
  umrah: [
    { key: "program", label: "البرنامج" },
    { key: "return_date", label: "تاريخ العودة", type: "date", ltr: true },
    { key: "makkah_hotel", label: "فندق مكة" },
    { key: "madinah_hotel", label: "فندق المدينة" },
    { key: "room", label: "نوع الغرفة" },
  ],
  visa: [
    { key: "country", label: "الدولة" },
    { key: "visa_type", label: "نوع التأشيرة" },
    { key: "duration", label: "المدة" },
    { key: "entries", label: "عدد السفرات" },
  ],
  transport: [
    { key: "from", label: "من" },
    { key: "to", label: "إلى" },
    { key: "time", label: "الساعة", type: "time", ltr: true },
    { key: "vehicle", label: "نوع المركبة" },
    { key: "trip", label: "ذهاب / ذهاب وعودة" },
    // class, driver and vehicle, optional (owner 2026-11-25)
    { key: "class", label: "الدرجة" },
    { key: "vehicle_type", label: "نوع السيارة" },
    { key: "driver_name", label: "اسم السائق" },
    { key: "driver_phone", label: "تليفون السائق", ltr: true },
    { key: "supervisor_phone", label: "تليفون المسؤول", ltr: true },
  ],
  daytrip: [
    { key: "trip", label: "الرحلة" },
    { key: "destination", label: "المكان" },
    { key: "start_time", label: "المعاد", type: "time", ltr: true },
    { key: "pax", label: "الأفراد" },
    { key: "pickup", label: "مكان التجمع" },
  ],
  hotel: [
    { key: "hotel_name", label: "الفندق" },
    { key: "city", label: "المدينة" },
    { key: "check_in", label: "الدخول", type: "date", ltr: true },
    { key: "check_out", label: "الخروج", type: "date", ltr: true },
    { key: "meal_plan", label: "الوجبات", ltr: true },
    { key: "rooms", label: "الغرف" },
  ],
  other: [{ key: "description", label: "تفاصيل الخدمة" }],
};

/** Short line describing a service booking from its details. */
export function serviceSummary(
  kind: string | null | undefined,
  d: Record<string, string> | null | undefined,
): string {
  const x = d ?? {};
  if (kind === "transport" || kind === "flight")
    return [x["from"] && x["to"] ? `${x["from"]} ← ${x["to"]}` : "", x["time"] ?? ""]
      .filter(Boolean)
      .join(" · ");
  if (kind === "visa") return [x["country"], x["visa_type"]].filter(Boolean).join(" · ");
  if (kind === "hajj" || kind === "umrah") return x["program"] ?? "";
  if (kind === "daytrip")
    return [x["trip"], x["option"], x["pax"], x["pickup"]].filter(Boolean).join(" · ");
  if (kind === "hotel") return [x["hotel_name"], x["city"], x["rooms"]].filter(Boolean).join(" · ");
  return x["description"] ?? "";
}

/** What a supplier offers in one line: visa countries, a transport route, or the title. */
export function serviceLine(s: {
  kind: string;
  title: string;
  countries: readonly string[];
  route_from: string;
  route_to: string;
}): string {
  if (s.kind === "visa" && s.countries.length) return s.countries.join("، ");
  if (s.kind === "transport" && (s.route_from || s.route_to))
    return `${s.route_from} ← ${s.route_to}`;
  return s.title;
}

// ------------------------------------------------------------------ children
/** Ages per room, resized to the number of rooms (extra rooms empty, removed rooms dropped). */
export function fitAges(ages: readonly (readonly number[])[] | undefined, qty: number): number[][] {
  return Array.from({ length: Math.max(0, qty) }, (_, i) => [...(ages?.[i] ?? [])]);
}
/** Drops trailing rooms with no children (what the database stores). */
export function trimAges(ages: number[][]): number[][] {
  const out = ages.map((a) => [...a]);
  while (out.length && out[out.length - 1]!.length === 0) out.pop();
  return out;
}
export const childCount = (ages: readonly (readonly number[])[] | undefined) =>
  (ages ?? []).reduce((s, a) => s + a.length, 0);
/** «طفلين (سن 9 و4)» */
export function kidsText(ages: readonly number[]): string {
  if (!ages.length) return "";
  const n = ages.length;
  const word = n === 1 ? "طفل" : n === 2 ? "طفلين" : `${n} أطفال`;
  const sorted = [...ages].sort((a, b) => b - a);
  return `${word} (سن ${sorted.join(" و")})`;
}

/** A service line's details as the editor sees them: only text values. The server also keeps
 *  objects there (`margin_floor`, R26-00036 / R26-00030) — those are kept aside unchanged and sent
 *  back with the save; reading them as text crashed the booking page («تعذر تحميل الصفحة»). */
export function splitDetails(d: Record<string, unknown> | null | undefined): {
  text: Record<string, string>;
  kept: Record<string, unknown>;
} {
  const text: Record<string, string> = {};
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d ?? {})) {
    if (typeof v === "string") text[k] = v;
    else if (v !== null && v !== undefined) kept[k] = v;
  }
  return { text, kept };
}
