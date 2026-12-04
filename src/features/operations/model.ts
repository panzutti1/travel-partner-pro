// Phase 3 operations: labels and pure pricing helpers (mirror the database rules for previews;
// the database recalculates and enforces every price on save).

export const MEAL_PLANS = {
  "": "بدون تحديد",
  RO: "إقامة فقط",
  BB: "إفطار",
  HB: "نصف إقامة",
  FB: "إقامة كاملة",
  AI: "شامل كليًا",
} as const;
export type MealPlan = keyof typeof MEAL_PLANS;

export const RESERVATION_STATUS = {
  draft: "مسودة",
  pending_confirmation: "بانتظار التأكيد",
  confirmed: "مؤكد",
  completed: "مكتمل",
  cancelled: "ملغى",
} as const;
export type ReservationStatus = keyof typeof RESERVATION_STATUS;

export const LINE_STATUS = {
  requested: "مطلوب",
  confirmed: "مؤكد",
  completed: "منفذ",
  cancelled: "ملغى",
  no_show: "لم يحضر",
} as const;
export type LineStatus = keyof typeof LINE_STATUS;

export const RESERVATION_SOURCES = {
  direct: "مباشر",
  social_media: "صفحات التواصل",
  phone: "هاتف",
  agency: "شركة سياحة",
  corporate: "جهة / مؤسسة",
  other: "أخرى",
} as const;
export type ReservationSource = keyof typeof RESERVATION_SOURCES;

export const PRICING_REQUEST_STATUS = {
  new: "جديد",
  in_progress: "قيد التسعير",
  priced: "تم التسعير",
  accepted: "مقبول",
  declined: "مرفوض",
  cancelled: "ملغى",
} as const;
export type PricingRequestStatus = keyof typeof PRICING_REQUEST_STATUS;

export const RATE_KIND = { sell: "بيع", cost: "تكلفة" } as const;
export const RATE_STATUS = { active: "نشط", draft: "مسودة", archived: "مؤرشف" } as const;

export const EVENT_LABELS: Record<string, string> = {
  created: "إنشاء الحجز",
  header_updated: "تعديل بيانات الحجز",
  stay_added: "إضافة إقامة",
  transfer_added: "إضافة نقل",
  extra_added: "إضافة خدمة",
  draft_line_removed: "حذف بند من المسودة",
  submitted: "إرسال للتأكيد",
  status_confirmed: "تأكيد الحجز",
  status_pending: "عودة لانتظار التأكيد",
  line_confirmed: "تأكيد بند",
  line_completed: "تنفيذ بند",
  line_cancelled: "إلغاء بند",
  line_no_show: "عدم حضور",
  line_requested: "إعادة البند للطلب",
  sell_amended: "تعديل سعر البيع",
  cost_recorded: "تسجيل تكلفة",
  completed: "إغلاق الحجز",
  cancelled: "إلغاء الحجز",
  guest_removed: "حذف نزيل",
};

export const STATUS_TONE: Record<string, string> = {
  draft: "bg-muted text-muted-foreground ring-border",
  requested: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  pending_confirmation: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  new: "bg-warn/14 text-[oklch(0.45_0.11_65)] ring-warn/30",
  in_progress: "bg-primary/10 text-primary ring-primary/25",
  priced: "bg-primary/10 text-primary ring-primary/25",
  confirmed: "bg-good/12 text-good ring-good/25",
  accepted: "bg-good/12 text-good ring-good/25",
  active: "bg-good/12 text-good ring-good/25",
  completed: "bg-good/12 text-good ring-good/25",
  cancelled: "bg-bad/10 text-bad ring-bad/25",
  declined: "bg-bad/10 text-bad ring-bad/25",
  no_show: "bg-bad/10 text-bad ring-bad/25",
  archived: "bg-muted text-muted-foreground ring-border",
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The company's Excel rules, used only as a "fill from the double price" helper in rate forms. */
export type FillRule = { tblDiscount: number; sglFactor: number; childFactor: number };
export const DEFAULT_FILL: FillRule = { tblDiscount: 0, sglFactor: 1.5, childFactor: 0.25 };

export function fillFromDouble(
  dbl: number,
  rule: FillRule,
): { TBL: number; SGL: number; child: number } {
  return {
    TBL: round2(3 * (dbl / 2 - rule.tblDiscount)),
    SGL: round2((dbl / 2) * rule.sglFactor),
    child: round2(dbl * rule.childFactor),
  };
}

export const WEEKDAYS: { iso: number; label: string; short: string }[] = [
  { iso: 6, label: "السبت", short: "سبت" },
  { iso: 7, label: "الأحد", short: "أحد" },
  { iso: 1, label: "الاثنين", short: "اثنين" },
  { iso: 2, label: "الثلاثاء", short: "ثلاثاء" },
  { iso: 3, label: "الأربعاء", short: "أربعاء" },
  { iso: 4, label: "الخميس", short: "خميس" },
  { iso: 5, label: "الجمعة", short: "جمعة" },
];

export function weekendText(days: number[]): string {
  const names = WEEKDAYS.filter((d) => days.includes(d.iso)).map((d) => d.label);
  return names.length ? names.join(" و") : "لا يوجد";
}

/** ISO weekday (Monday = 1 … Sunday = 7) of a yyyy-mm-dd date, like Postgres isodow. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Same order as ops_private.price_nights: a specific-date price, then weekend, then weekday. */
export function nightPrice(input: {
  date: string;
  weekendDays: number[];
  weekday: number;
  weekend: number | null;
  datePrice?: number | null;
}): number {
  if (input.datePrice != null) return input.datePrice;
  if (input.weekend != null && input.weekendDays.includes(isoWeekday(input.date)))
    return input.weekend;
  return input.weekday;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function todayIso(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
}

/**
 * A booking written on paper on a day off is entered when the agent is back (owner 2026-12-05): a new
 * service may start up to LATE_DAYS back. The server keeps the same limit and asks why (late_note).
 */
export const LATE_DAYS = 3;
export const earliestBookDate = (): string => addDays(todayIso(), -LATE_DAYS);

/**
 * Stay line total exactly as reservation_add_stay + reservation_line_totals compute it.
 * rateTotal = the season price of one room (or one child) for all nights; a manual unit is a
 * per-night price applied to every night. null = a price is still missing.
 */
export function stayTotal(input: {
  nights: number;
  rooms: { qty: number; rateTotal: number | null; manualUnit: number | null }[];
  children: number;
  childRateTotal: number | null;
  childManualUnit: number | null;
  freeRooms: number;
  dblRateTotal: number | null;
  adjustment: number;
}): number | null {
  let total = 0;
  for (const r of input.rooms) {
    if (r.manualUnit !== null) total += round2(r.manualUnit * input.nights) * r.qty;
    else if (r.rateTotal !== null) total += r.rateTotal * r.qty;
    else return null;
  }
  if (input.children > 0) {
    if (input.childManualUnit !== null)
      total += round2(input.childManualUnit * input.nights) * input.children;
    else if (input.childRateTotal !== null) total += input.childRateTotal * input.children;
    else return null;
  }
  if (input.freeRooms > 0) {
    if (input.dblRateTotal === null) return null;
    total -= round2(input.freeRooms * input.dblRateTotal);
  }
  return round2(total + input.adjustment);
}

export function nights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  return Math.round(
    (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000,
  );
}

export function formatMoney(value: number | string | null | undefined, currency: string): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "string" ? Number(value) : value;
  return `${new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${currency}`;
}

/** Totals object from the database ({"EGP": 123.4}) → readable lines; currencies are never summed together. */
export function totalsText(totals: unknown): string {
  if (!totals || typeof totals !== "object") return "—";
  const entries = Object.entries(totals as Record<string, unknown>).filter(
    ([, v]) => typeof v === "number",
  );
  if (entries.length === 0) return "—";
  return entries.map(([c, v]) => formatMoney(v as number, c)).join(" + ");
}

/** {"DBL": 2} style JSON -> numbers only. */
export function parseNumberMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      if (typeof v === "number") out[k] = v;
  }
  return out;
}

export function dateAr(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "short", year: "numeric" });
}

export function dateTimeAr(v: string | null | undefined): string {
  if (!v) return "—";
  return new Date(v).toLocaleString("ar-EG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Room price grid (season editor / offers): text inputs → validated numbers.
export type GridRoom = { id: string; code: string; name: string };
export type GridValue = Record<string, { weekday: string; weekend: string }>;
export type ChildValue = { weekday: string; weekend: string };

/** Grid values → database rows; validates that weekday is set when weekend is. */
export function gridToRooms(
  rooms: GridRoom[],
  value: GridValue,
): { room_type_id: string; code: string; weekday: number; weekend: number | null }[] {
  const out: { room_type_id: string; code: string; weekday: number; weekend: number | null }[] = [];
  for (const r of rooms) {
    const v = value[r.code];
    if (!v) continue;
    const wd = v.weekday.trim() === "" ? null : Number(v.weekday);
    const we = v.weekend.trim() === "" ? null : Number(v.weekend);
    if (wd === null && we === null) continue;
    if (wd === null) throw new Error(`أدخل سعر وسط الأسبوع للغرفة ${r.code}`);
    if (!(wd > 0) || (we !== null && !(we > 0)))
      throw new Error(`أسعار الغرفة ${r.code} يجب أن تكون أكبر من صفر`);
    out.push({ room_type_id: r.id, code: r.code, weekday: wd, weekend: we });
  }
  return out;
}

export function childToPrices(child: ChildValue): {
  weekday: number | null;
  weekend: number | null;
} {
  const wd = child.weekday.trim() === "" ? null : Number(child.weekday);
  const we = child.weekend.trim() === "" ? null : Number(child.weekend);
  if (wd === null && we !== null) throw new Error("أدخل سعر الطفل لوسط الأسبوع");
  if ((wd !== null && !(wd >= 0)) || (we !== null && !(we >= 0)))
    throw new Error("سعر الطفل غير صالح");
  return { weekday: wd, weekend: we };
}
