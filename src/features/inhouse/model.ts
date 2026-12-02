// «الإقامة الحالية»: pure helpers. The numbers come from the server (`public.inhouse_*`), which derives
// everything from the booking's stage — nothing here decides who is in the hotel.

export type OpStatus =
  | "awaiting"
  | "pending_supplier"
  | "upcoming"
  | "in_house"
  | "checked_out"
  | "no_show";

export const OP_LABEL: Record<OpStatus, string> = {
  awaiting: "لسه ماتبعتش للمورد",
  pending_supplier: "مستنية تأكيد المورد",
  upcoming: "مؤكد · وصول قادم",
  in_house: "ساكن دلوقتي",
  checked_out: "خلصت إقامته",
  no_show: "لم يسكن",
};

export const OP_TONE: Record<OpStatus, string> = {
  awaiting: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  pending_supplier: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  upcoming: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  in_house: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  checked_out: "bg-muted text-muted-foreground",
  no_show: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

export type Kpi = {
  rooms_now: number;
  guests_now: number;
  hotels_now: number;
  arrivals_expected: number;
  arrivals_expected_rooms: number;
  arrivals_expected_guests: number;
  pending: number;
  pending_rooms: number;
  pending_guests: number;
  no_show: number;
  departures_today: number;
};

export type DayRow = {
  day: string;
  rooms: number;
  guests: number;
  exp_rooms: number;
  exp_guests: number;
  arrivals: number;
  exp_arrivals: number;
  departures: number;
  pending: number;
  pending_rooms: number;
  pending_guests: number;
};

export type Overview = {
  today: string;
  from: string;
  to: string;
  kpi: Kpi;
  days: DayRow[];
  hotels: { id: string; name: string; city?: string }[];
};

export type InHouseBooking = {
  reservation_id: string;
  ref: string;
  group_id: string | null;
  hotel_id: string;
  hotel_name: string;
  supplier_name: string | null;
  customer_name: string | null;
  lead_guest: string | null;
  check_in: string;
  check_out: string;
  nights: number;
  op_status: OpStatus;
  supplier_status: "pending" | "confirmed" | "not_sent";
  rooms: number;
  guests: number;
  room_types: string;
  confirmation_no: string | null;
  in_date: string | null;
  out_date: string | null;
  no_show_at: string | null;
  no_show_note: string | null;
  auto_no_show: boolean;
  checked_in_at: string | null;
  checked_out_at: string | null;
};

export type ReportHotel = {
  hotel_id: string;
  hotel: string;
  room_nights: number;
  guest_nights: number;
  exp_room_nights: number;
  exp_guest_nights: number;
  avg_rooms: number;
  avg_guests: number;
  arrivals: number;
  departures: number;
  pending: number;
  no_show: number;
};
export type Report = { from: string; to: string; days: number; actual_days: number; hotels: ReportHotel[] };

export function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export function monthStart(d: string): string {
  return `${d.slice(0, 7)}-01`;
}
export function monthEnd(d: string): string {
  const x = new Date(`${monthStart(d)}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
}
/** Saturday-first week (Egypt). */
export function weekStart(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  return addDays(d, -((x.getUTCDay() + 1) % 7));
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export type Preset = "today" | "week" | "month" | "custom";
export type CalView = "day" | "week" | "month";

export function presetRange(p: Exclude<Preset, "custom">, today: string): [string, string] {
  if (p === "today") return [today, today];
  if (p === "week") {
    const s = weekStart(today);
    return [s, addDays(s, 6)];
  }
  return [monthStart(today), monthEnd(today)];
}

/** Cells of the month grid (weeks start on Saturday), padded with days of the neighbour months. */
export function monthGrid(anchor: string): string[] {
  const first = monthStart(anchor);
  const start = weekStart(first);
  const end = monthEnd(anchor);
  const n = Math.ceil((daysBetween(start, end) + 1) / 7) * 7;
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

export const WEEKDAYS = ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"];

export function dayLabel(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
export function monthLabel(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("ar-EG", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function sumDays(days: DayRow[]) {
  return days.reduce(
    (a, d) => ({
      rooms: a.rooms + d.rooms,
      guests: a.guests + d.guests,
      arrivals: a.arrivals + d.arrivals + d.exp_arrivals,
      departures: a.departures + d.departures,
    }),
    { rooms: 0, guests: 0, arrivals: 0, departures: 0 },
  );
}

// ── Room types instead of guests (owner 2026-11-29: «مش عايز عدد ضيوف، عايز عدد غرف بس، والغرف دي دبل ولا
// تريبل ولا سنجل … شيل عدد ضيوف») ──

const TYPE_WORDS: [RegExp, string][] = [
  [/^(sgl|single|sngl|سنجل|سينجل|فردي|فردية)$/i, "سنجل"],
  [/^(dbl|double|dbl\/twn|twn|twin|دبل|دوبل|مزدوج|مزدوجة|توين)$/i, "دبل"],
  [/^(tbl|trp|tpl|triple|تريبل|ترپل|ثلاثي|ثلاثية)$/i, "تريبل"],
  [/^(qud|qd|quad|quadruple|كواد|رباعي|رباعية)$/i, "رباعي"],
  [/^(ste|suite|سويت|جناح)$/i, "سويت"],
  [/^(fam|family|فاميلي|عائلي|عائلية)$/i, "فاميلي"],
];
/** «DBL» / «Double» / «دبل» → «دبل» … anything else as written. */
export function roomTypeName(raw: string): string {
  const w = raw.trim();
  for (const [re, name] of TYPE_WORDS) if (re.test(w)) return name;
  return w;
}

/**
 * Rooms per type from a booking's text: contracted «DBL ×2، SGL ×1» or outside «2 دبل + 1 تريبل» (children
 * «+ 2 طفل» are not rooms).
 */
export function roomTypeCounts(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of text.split(/[،,+]/)) {
    const p = part.trim();
    if (!p || /طفل|أطفال|اطفال|child/i.test(p)) continue;
    let name = "";
    let qty = 1;
    const a = p.match(/^(.+?)\s*[×x*]\s*(\d+)$/i);
    const b = p.match(/^(\d+)\s+(.+)$/);
    if (a) {
      name = a[1]!;
      qty = Number(a[2]);
    } else if (b) {
      qty = Number(b[1]);
      name = b[2]!;
    } else name = p;
    const k = roomTypeName(name);
    if (k && qty > 0) out.set(k, (out.get(k) ?? 0) + qty);
  }
  return out;
}

const TYPE_ORDER = ["سنجل", "دبل", "تريبل", "رباعي", "فاميلي", "سويت"];
/** «4 دبل · 2 تريبل · 1 سنجل» (usual order, unknown types after). */
export function typesText(m: ReadonlyMap<string, number>): string {
  return [...m]
    .filter(([, q]) => q > 0)
    .sort(
      ([a], [b]) =>
        (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b),
    )
    .map(([t, q]) => `${q.toLocaleString("ar-EG")} ${t}`)
    .join(" · ");
}

/** Sum the room types of many bookings. */
export function addTypes(rows: readonly Pick<InHouseBooking, "room_types">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) for (const [t, q] of roomTypeCounts(r.room_types)) m.set(t, (m.get(t) ?? 0) + q);
  return m;
}

/** The bookings that hold rooms on a day (the calendar's «غرف» for that day): stay covers the night. */
export function bookingsOnDay(rows: readonly InHouseBooking[], day: string): InHouseBooking[] {
  return rows.filter(
    (b) =>
      b.op_status !== "no_show" &&
      b.check_in <= day &&
      (b.out_date ?? b.check_out) > day,
  );
}

/**
 * The bookings of ONE day for the day window of the calendar (owner 2026-12-02: «يجيب تفاصيل اليوم ده بس،
 * مش اللي قبليه ولا اللي بعديه»): staying that night, arriving that day or leaving that day. The server's
 * list for a day also returns every earlier booking (it filters on check-in only), so the window filters here.
 */
export function bookingsOfDay(rows: readonly InHouseBooking[], day: string): InHouseBooking[] {
  return rows.filter((b) => {
    if (b.op_status === "no_show") return b.check_in === day;
    const out = b.out_date ?? b.check_out;
    return b.check_in <= day && out >= day;
  });
}
