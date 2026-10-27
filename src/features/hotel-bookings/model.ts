// Pure helpers for hotel bookings (labels, sections, totals). The server is the source of truth.

/** Sections of the booking pipeline as returned by hotel_booking_board.section. */
export const SECTIONS = {
  awaiting: { label: "انتظار التأكيد", hint: "أكمل أسماء المستلمين وسجّل الدفع ثم أرسل للفندق" },
  hotel: { label: "تأكيد من الفندق", hint: "بانتظار رقم تأكيد الفندق" },
  collect: { label: "حجز مؤكد تحصيل", hint: "العميل لم يسدد المبلغ كاملًا" },
  confirmed: { label: "حجز مؤكد", hint: "مدفوع بالكامل حتى يوم الوصول" },
  checkin: { label: "تسكين", hint: "يوم الوصول: أكد أن الغرف المتفق عليها تم تسكينها" },
  refund: { label: "مطلوب رد للعميل", hint: "بعد التسكين: العميل دفع أكثر من المستحق" },
  done: { label: "حجز مكتمل", hint: "تم التسكين والحساب مسدد بالكامل — لا تعديل" },
} as const;
export type SectionKey = keyof typeof SECTIONS;
export const SECTION_ORDER: SectionKey[] = [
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
  awaiting: "انتظار التأكيد",
  hotel_confirmation: "تأكيد من الفندق",
  confirmed: "مؤكد من الفندق",
  checked_in: "تم التسكين",
  cancelled: "ملغى",
};

export const EVENT_TEXT: Record<string, string> = {
  created: "إنشاء الحجز",
  hotel_booking_created: "إنشاء حجز الفندق",
  submitted: "إرسال الحجز",
  stay_added: "إضافة الإقامة",
  rooms_changed: "تعديل الغرف",
  guest_names_saved: "حفظ أسماء المستلمين",
  payment_allocated: "تسجيل دفعة",
  payment_released: "فك تخصيص دفعة",
  sent_to_hotel: "إرسال للفندق",
  line_confirmed: "تأكيد من الفندق",
  status_confirmed: "الحجز مؤكد",
  checked_in: "تأكيد التسكين",
  refund_paid: "رد مبلغ للعميل",
  transfer_confirmed: "الحسابات أكدت وصول التحويل",
  transfer_rejected: "الحسابات: التحويل لم يصل (أُلغي المبلغ)",
  sell_agreed: "سعر البيع المتفق مع العميل",
  cancelled: "إلغاء الحجز",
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
