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

export type RateRule = {
  dbl: number;
  tblDiscount: number;
  sglFactor: number;
  childFactor: number;
  overrides: Record<string, number>;
};

/** Same formula as public.stay_room_price (database). */
export function roomPrice(rule: RateRule, code: string): number | null {
  const o = rule.overrides[code];
  if (typeof o === "number") return round2(o);
  if (code === "DBL") return round2(rule.dbl);
  if (code === "TBL") return round2(3 * (rule.dbl / 2 - rule.tblDiscount));
  if (code === "SGL") return round2((rule.dbl / 2) * rule.sglFactor);
  return null;
}

export function childPrice(rule: RateRule): number {
  return round2(rule.dbl * rule.childFactor);
}

/** Stay line total exactly as public.reservation_line_totals computes it. */
export function stayTotal(input: {
  nights: number;
  rooms: { qty: number; unit: number }[];
  children: number;
  childUnit: number;
  freeRooms: number;
  freeUnit: number;
  adjustment: number;
}): number {
  const perNight =
    input.rooms.reduce((s, r) => s + r.qty * r.unit, 0) +
    input.children * input.childUnit -
    input.freeRooms * input.freeUnit;
  return round2(perNight * input.nights + input.adjustment);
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

export function parseOverrides(value: unknown): Record<string, number> {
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
