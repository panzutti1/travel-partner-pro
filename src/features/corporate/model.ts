// «Corporate (B2B)» — pure helpers shared by the system's screens and the public site (corporate/).
// Owner 2026-12-20: contract rate sheets per hotel (SGL / DBL / TPL per period), independent of the system's prices and
// costs (no comparison at all), shown on the public site <domain>/corporate; booking = WhatsApp only.
// The database (public.corp_* → ops_private.corp_*) is the judge; these only mirror its rules for the screen.

export type Period = {
  id?: string;
  from: string; // yyyy-mm-dd
  to: string;
  room: string;
  meal: string;
  currency: string;
  sgl: number | null;
  dbl: number | null;
  tpl: number | null;
  quad: number | null;
  weekend: number | null;
  holiday: number | null;
  child_policy: string;
  extra_charges: string;
  notes: string;
  sort_no?: number;
  updated_at?: string;
};

export type HotelInfo = {
  id: string;
  code: string;
  name: string;
  destination: string;
  description: string;
  highlights: string;
  stars: number | null;
  amenities: string[];
  address: string;
  check_in: string;
  check_out: string;
  map_url: string;
  status: string;
  photos: string[];
  rooms: {
    id: string;
    code: string;
    name: string;
    max_adults: number | null;
    max_children: number | null;
  }[];
};

export type CorpConfig = {
  slug: string;
  published: boolean;
  published_at: string | null;
  hero: string;
  beach: string;
  card: string;
  gallery: string[];
  meal_plan: string;
  child_policy: string;
  extra_charges: string;
  notes: string;
  sort_no: number;
  updated_at: string;
};

export type LogRow = {
  at: string;
  by: string;
  action: "create" | "update" | "archive" | "publish" | "unpublish" | "hotel";
  period: string | null;
  before: Partial<Period> | null;
  after: Partial<Period> | null;
};

export type HotelData = {
  today: string;
  hotel: HotelInfo;
  config: CorpConfig | null;
  live: boolean;
  missing: string[];
  periods: Period[];
  log: LogRow[];
};

export type DashRow = {
  id: string;
  code: string;
  name: string;
  destination: string;
  stars: number | null;
  photo: string;
  published: boolean;
  live: boolean;
  missing: string[];
  periods: number;
  valid_periods: number;
  expired: boolean;
  updated_at: string;
};

export type Dashboard = {
  today: string;
  hotels: DashRow[];
  stats: {
    published: number;
    active_periods: number;
    expired: number;
    pending: number;
    total: number;
  };
};

/** What a visitor reads (public.corp_site_*): no ids, no costs, no supplier. */
export type SitePeriod = Omit<Period, "id" | "sort_no" | "updated_at">;
export type SiteHotel = {
  slug: string;
  name: string;
  destination: string;
  stars: number | null;
  amenities: string[];
  meal_plan: string;
  card: string;
  hero: string;
  /** who answers this hotel's booking requests (by hotel, else by area, else the general number) */
  booking?: { name: string; whatsapp: string; phone: string } | null;
  periods: SitePeriod[];
  description?: string;
  highlights?: string;
  beach?: string;
  gallery?: string[];
  child_policy?: string;
  extra_charges?: string;
  notes?: string;
  check_in?: string;
  check_out?: string;
  address?: string;
  map_url?: string;
};
export type ContactKind = "management" | "reservation" | "financial";
export type SitePerson = {
  kind: ContactKind;
  name: string;
  phone: string;
  whatsapp: string;
  note: string;
};
export type Contact = SitePerson & {
  id?: string;
  destinations: string[];
  hotels: string[];
  show_on_site?: boolean;
};
export const KIND_LABEL: Record<ContactKind, string> = {
  management: "الإدارة",
  reservation: "الحجوزات",
  financial: "الحسابات",
};

/** Egyptian mobile as typed («010 08305211», «1069909292») → WhatsApp digits (mirror of ops_private.corp_wa). */
export function waDigits(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (/^201\d{9}$/.test(d)) return d;
  if (/^01\d{9}$/.test(d)) return "2" + d;
  if (/^1\d{9}$/.test(d)) return "20" + d;
  return d.length >= 8 && d.length <= 15 ? d : "";
}

export type SiteCatalog = {
  today: string;
  contact: { whatsapp: string; phone: string; email: string };
  /** management + financial department numbers for the side menu */
  people?: SitePerson[];
  hotels: SiteHotel[];
};

export const MEAL_PLANS = [
  "Room Only",
  "Bed & Breakfast",
  "Half Board",
  "Full Board",
  "Soft All Inclusive",
  "All Inclusive",
  "Ultra All Inclusive",
] as const;

export const OCC = ["sgl", "dbl", "tpl", "quad"] as const;
export type Occ = (typeof OCC)[number];
export const OCC_LABEL: Record<Occ, string> = { sgl: "SGL", dbl: "DBL", tpl: "TPL", quad: "QUAD" };

export const emptyPeriod = (from = "", to = ""): Period => ({
  from,
  to,
  room: "",
  meal: "",
  currency: "EGP",
  sgl: null,
  dbl: null,
  tpl: null,
  quad: null,
  weekend: null,
  holiday: null,
  child_policy: "",
  extra_charges: "",
  notes: "",
});

// ── dates ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function todayCairo(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function nightsBetween(a: string, b: string): number {
  if (!a || !b) return 0;
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}
export const isIso = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T12:00:00Z"));
const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
/** «03 Dec 2026» */
export function dayLabel(iso: string): string {
  if (!isIso(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return `${d} ${MONTHS_EN[Number(m) - 1]} ${y}`;
}
/** «02-12-2026» as on the reference sheet */
export const dmy = (iso: string) => (isIso(iso) ? iso.split("-").reverse().join("-") : iso);

export type PeriodState = "expired" | "current" | "upcoming";
export function periodState(p: Pick<Period, "from" | "to">, today: string): PeriodState {
  if (p.to < today) return "expired";
  if (p.from > today) return "upcoming";
  return "current";
}

// ── validation (mirror of ops_private.corp_period_save / corp_sheet_save) ─────────────────────────────────────────
const norm = (s: string) => s.trim().toLowerCase();
export function periodProblem(p: Period): string | null {
  if (!isIso(p.from) || !isIso(p.to)) return "اكتب من تاريخ وإلى تاريخ";
  if (p.to < p.from) return "«إلى» قبل «من»";
  if (nightsBetween(p.from, p.to) > 400) return "الفترة أطول من سنة";
  const prices = OCC.map((k) => p[k]).filter((v) => v != null);
  if (!prices.length) return "اكتب سعر واحد على الأقل";
  if (prices.some((v) => !(Number(v) > 0))) return "الأسعار لازم تكون أكبر من صفر";
  if ((p.weekend ?? 0) < 0 || (p.holiday ?? 0) < 0) return "الـ supplement مينفعش يبقى بالسالب";
  return null;
}

/** Index pairs of rows that overlap on the same room + meal plan. */
export function overlaps(rows: readonly Period[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]!;
      const b = rows[j]!;
      if (!isIso(a.from) || !isIso(a.to) || !isIso(b.from) || !isIso(b.to)) continue;
      if (norm(a.room) !== norm(b.room) || norm(a.meal) !== norm(b.meal)) continue;
      if (a.from <= b.to && b.from <= a.to) out.push([i, j]);
    }
  return out;
}

export function sheetProblems(rows: readonly Period[]): Map<number, string> {
  const m = new Map<number, string>();
  rows.forEach((r, i) => {
    const p = periodProblem(r);
    if (p) m.set(i, p);
  });
  for (const [i, j] of overlaps(rows)) {
    if (!m.has(i)) m.set(i, `متداخلة مع السطر ${j + 1}`);
    if (!m.has(j)) m.set(j, `متداخلة مع السطر ${i + 1}`);
  }
  return m;
}

const SAME_KEYS: (keyof Period)[] = [
  "from",
  "to",
  "room",
  "meal",
  "currency",
  "sgl",
  "dbl",
  "tpl",
  "quad",
  "weekend",
  "holiday",
  "child_policy",
  "extra_charges",
  "notes",
];
export const samePeriod = (a: Period, b: Period) =>
  SAME_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** What «حفظ التعديلات» sends: changed / new rows and archived ids. */
export function sheetDiff(saved: readonly Period[], draft: readonly Period[]) {
  const byId = new Map(saved.map((p) => [p.id!, p]));
  const keep = new Set(draft.map((p) => p.id).filter(Boolean));
  const rows = draft.filter((p) => !p.id || !byId.has(p.id) || !samePeriod(byId.get(p.id)!, p));
  const archive = saved.filter((p) => !keep.has(p.id)).map((p) => p.id!);
  return { rows, archive, dirty: rows.length > 0 || archive.length > 0 };
}

export function duplicatePeriod(p: Period): Period {
  // the copy starts the day after the original ends, same length
  const len = Math.max(0, nightsBetween(p.from, p.to));
  const from = isIso(p.to) ? addDays(p.to, 1) : "";
  const { id: _id, updated_at: _u, ...rest } = p;
  return { ...rest, from, to: from ? addDays(from, len) : "" };
}

// ── prices by travel dates (the site) ─────────────────────────────────────────────────────────────────────────
/** Live periods only (never an expired one), sorted. */
export function livePeriods<T extends Pick<Period, "from" | "to">>(
  rows: readonly T[],
  today: string,
): T[] {
  return rows.filter((p) => p.to >= today).sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * The periods that cover a stay (arrival … the night before departure). With no dates: the current period, else
 * the next one. A stay over two periods returns both (each night is priced by its own period).
 */
export function periodsForStay<T extends Pick<Period, "from" | "to">>(
  rows: readonly T[],
  today: string,
  arrival?: string,
  departure?: string,
): T[] {
  const live = livePeriods(rows, today);
  if (!arrival || !isIso(arrival)) {
    const cur = live.filter((p) => p.from <= today);
    if (cur.length) return cur;
    const first = live[0];
    return first ? live.filter((p) => p.from === first.from) : [];
  }
  const lastNight =
    departure && isIso(departure) && departure > arrival ? addDays(departure, -1) : arrival;
  return live.filter((p) => p.from <= lastNight && p.to >= arrival);
}

/** Nights of a stay that no live period covers (the site says «السعر عند الطلب» for them). */
export function uncoveredNights(
  rows: readonly Pick<Period, "from" | "to">[],
  today: string,
  arrival: string,
  departure: string,
): number {
  const n = nightsBetween(arrival, departure);
  let miss = 0;
  for (let i = 0; i < n; i++) {
    const d = addDays(arrival, i);
    if (d < today || !rows.some((p) => p.from <= d && p.to >= d)) miss++;
  }
  return miss;
}

export const money = (v: number | null | undefined) =>
  v == null ? "—" : Math.round(v).toLocaleString("en-US");

export const STARS = (n: number | null | undefined) => "★".repeat(Math.max(0, Math.min(7, n ?? 0)));

// ── WhatsApp (click-to-chat; the visitor presses Send himself) ──────────────────────────────────────────────────
export type BookingForm = {
  agency: string;
  contact: string;
  mobile: string;
  hotel: string;
  destination: string;
  arrival: string;
  departure: string;
  rooms: number;
  adults: number;
  children: number;
  roomType: string;
  meal: string;
  price: string;
  notes: string;
};

export function bookingProblem(f: BookingForm): string | null {
  if (f.agency.trim().length < 2) return "اكتب اسم الشركة";
  if (f.contact.trim().length < 2) return "اكتب اسم المسؤول";
  if (f.mobile.replace(/\D/g, "").length < 8) return "اكتب رقم موبايل صحيح";
  if (!isIso(f.arrival) || !isIso(f.departure)) return "اختار تاريخ الوصول والمغادرة";
  if (f.departure <= f.arrival) return "تاريخ المغادرة لازم يكون بعد الوصول";
  if (!(f.rooms >= 1)) return "عدد الغرف";
  if (!(f.adults >= 1)) return "عدد البالغين";
  return null;
}

export function bookingMessage(f: BookingForm, en = false): string {
  const L = en
    ? [
        "Hello,",
        "I'd like to request a booking:",
        "Agency",
        "Contact person",
        "Mobile",
        "Hotel",
        "Destination",
        "Arrival",
        "Departure",
        "Nights",
        "Rooms",
        "Adults",
        "Children",
        "Room type",
        "Meal plan",
        "Contract price shown",
        "Notes",
        "Please confirm availability and the final price.",
      ]
    : [
        "السلام عليكم،",
        "أريد طلب حجز:",
        "اسم الشركة",
        "اسم المسؤول",
        "رقم الموبايل",
        "الفندق",
        "الوجهة",
        "تاريخ الوصول",
        "تاريخ المغادرة",
        "عدد الليالي",
        "عدد الغرف",
        "عدد البالغين",
        "عدد الأطفال",
        "نوع الغرفة",
        "نظام الإقامة",
        "السعر التعاقدي المعروض",
        "ملاحظات",
        "برجاء تأكيد التوافر والسعر النهائي.",
      ];
  const line = (i: number, v: string | number) => (String(v).trim() ? `${L[i]}: ${v}` : null);
  return [
    L[0],
    L[1],
    line(2, f.agency),
    line(3, f.contact),
    line(4, f.mobile),
    line(5, f.hotel),
    line(6, f.destination),
    line(7, f.arrival),
    line(8, f.departure),
    line(9, Math.max(0, nightsBetween(f.arrival, f.departure))),
    line(10, f.rooms),
    line(11, f.adults),
    line(12, f.children),
    line(13, f.roomType),
    line(14, f.meal),
    line(15, f.price),
    line(16, f.notes),
    "",
    L[17],
  ]
    .filter((x): x is string => x !== null)
    .join("\n");
}

/** https://wa.me/<digits>?text=… — opens WhatsApp with the message ready; nothing is sent by us. */
export function whatsappUrl(number: string, text: string): string {
  const digits = number.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// ── Excel import (header guess + values) ──────────────────────────────────────────────────────────────────────
const HEAD: [keyof Period, RegExp][] = [
  ["from", /^(from|من|من تاريخ|start|date from|check ?in|بداية الفترة)$/i],
  ["to", /^(to|الى|إلى|الي|إلى تاريخ|الى تاريخ|end|date to|check ?out|نهاية الفترة)$/i],
  ["sgl", /^(sgl|single|سنجل|فردي|مفردة|غرفة مفردة)$/i],
  ["dbl", /^(dbl|double|دبل|مزدوجة|ثنائي|غرفة مزدوجة)$/i],
  ["tpl", /^(tpl|triple|تربل|ثلاثي|ثلاثية|غرفة ثلاثية)$/i],
  ["quad", /^(quad|quadruple|رباعي|رباعية)$/i],
  ["room", /^(room|room type|الغرفة|نوع الغرفة)$/i],
  ["meal", /^(meal|meal plan|board|نظام الإقامة|الإقامة|الوجبات)$/i],
  ["currency", /^(currency|cur|العملة)$/i],
  ["weekend", /^(weekend|weekend \+|weekend supplement|ويك ?اند|نهاية الأسبوع)$/i],
  ["holiday", /^(holiday|holiday \+|holiday supplement|الأعياد|المواسم)$/i],
  ["child_policy", /^(child|children|child policy|الأطفال|سياسة الأطفال)$/i],
  ["extra_charges", /^(extra|extras|extra charges|charges|إضافات|رسوم إضافية)$/i],
  ["notes", /^(note|notes|remarks|ملاحظات)$/i],
];

export function guessColumns(head: readonly string[]): Partial<Record<keyof Period, number>> {
  const out: Partial<Record<keyof Period, number>> = {};
  head.forEach((h, i) => {
    const t = h.trim().replace(/\s+/g, " ");
    const hit = HEAD.find(([k, re]) => out[k] === undefined && re.test(t));
    if (hit) out[hit[0]] = i;
  });
  return out;
}

const MON: Record<string, number> = Object.fromEntries(
  MONTHS_EN.map((m, i) => [m.toLowerCase(), i + 1] as const),
);
const AR_DIGITS = /[٠-٩]/g;
const toLatin = (s: string) => s.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) - 0x660));

/**
 * «2026-12-03», «3/12/2026», «03-12-2026», «03 Dec 2026», «03 Dec» (year from `year`), Excel day numbers.
 */
export function readDate(raw: string, year?: number): string | null {
  const s = toLatin(String(raw ?? "").trim());
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fix(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return fix(m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!, +m[2]!, +m[1]!);
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*\.?(?:[\s-,]+(\d{2,4}))?$/);
  if (m) {
    const mon = MON[m[2]!.toLowerCase()];
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : year;
    if (mon && y) return fix(y, mon, +m[1]!);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
function fix(y: number, mo: number, d: number): string | null {
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(iso + "T12:00:00Z");
  return !Number.isNaN(+dt) && dt.getUTCDate() === d && dt.getUTCMonth() + 1 === mo ? iso : null;
}

export function readPrice(raw: string): number | null {
  const s = toLatin(String(raw ?? ""))
    .replace(/[,\s،]/g, "")
    .replace(/[^\d.]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * Rows of an imported sheet → periods. A date written without a year («03 Dec») takes this year, or next year when
 * that day already passed more than a month ago; a «to» before its «from» moves to the next year (Dec → Jan).
 */
export function importRows(
  table: readonly string[][],
  today: string,
): { rows: Period[]; skipped: { line: number; reason: string }[]; head: number } {
  const headAt = table.findIndex((r) => {
    const c = guessColumns(r);
    return c.from !== undefined && c.to !== undefined;
  });
  if (headAt < 0)
    return { rows: [], skipped: [{ line: 1, reason: "مش لاقي عمود From و To" }], head: -1 };
  const col = guessColumns(table[headAt]!);
  const y0 = Number(today.slice(0, 4));
  const rows: Period[] = [];
  const skipped: { line: number; reason: string }[] = [];
  for (let i = headAt + 1; i < table.length; i++) {
    const r = table[i]!;
    const cell = (k: keyof Period) => (col[k] === undefined ? "" : (r[col[k]!] ?? "").trim());
    if (!r.some((c) => String(c ?? "").trim())) continue;
    let from = readDate(cell("from"), y0);
    let to = readDate(cell("to"), y0);
    if (from && !/\d{4}/.test(toLatin(cell("from"))) && from < addDays(today, -31))
      from = readDate(cell("from"), y0 + 1);
    if (from && to && to < from && !/\d{4}/.test(toLatin(cell("to"))))
      to = readDate(cell("to"), Number(from.slice(0, 4)) + 1);
    const p: Period = {
      ...emptyPeriod(from ?? "", to ?? ""),
      room: cell("room"),
      meal: cell("meal"),
      currency: (cell("currency") || "EGP").toUpperCase().slice(0, 3),
      sgl: readPrice(cell("sgl")),
      dbl: readPrice(cell("dbl")),
      tpl: readPrice(cell("tpl")),
      quad: readPrice(cell("quad")),
      weekend: readPrice(cell("weekend")),
      holiday: readPrice(cell("holiday")),
      child_policy: cell("child_policy"),
      extra_charges: cell("extra_charges"),
      notes: cell("notes"),
    };
    if (!/^[A-Z]{3}$/.test(p.currency)) p.currency = "EGP";
    const why = !from || !to ? "تاريخ مش مفهوم" : periodProblem(p);
    if (why) skipped.push({ line: i + 1, reason: why });
    else rows.push(p);
  }
  return { rows, skipped, head: headAt };
}

export const EXPORT_HEAD = [
  "From",
  "To",
  "Room",
  "Meal Plan",
  "Currency",
  "SGL",
  "DBL",
  "TPL",
  "QUAD",
  "Weekend +",
  "Holiday +",
  "Child policy",
  "Extra charges",
  "Notes",
];
export const exportRow = (p: Period): (string | number)[] => [
  p.from,
  p.to,
  p.room,
  p.meal,
  p.currency,
  p.sgl ?? "",
  p.dbl ?? "",
  p.tpl ?? "",
  p.quad ?? "",
  p.weekend ?? "",
  p.holiday ?? "",
  p.child_policy,
  p.extra_charges,
  p.notes,
];
