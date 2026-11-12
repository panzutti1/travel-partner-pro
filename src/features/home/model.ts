// The home page's top: greeting, today's chips, the booking river, arrivals and destinations.
// Pure helpers over booking_board rows (grouped like the stages sheet).
import type { SheetRow } from "@/features/hotel-bookings/sheet";
import { tabOf, type SectionKey } from "@/features/hotel-bookings/model";

/** «صباح الخير» until 12, «مساء الخير» after (Cairo hour). */
export function greeting(hour: number) {
  return hour >= 4 && hour < 12 ? "صباح الخير" : "مساء الخير";
}

/** Today in words, Gregorian and Hijri (Umm al-Qura), Arabic digits as the locale writes them. */
export function datesAr(d: Date) {
  const tz = { timeZone: "Africa/Cairo" } as const;
  const greg = new Intl.DateTimeFormat("ar-EG", {
    ...tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
  let hijri = "";
  try {
    hijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", {
      ...tz,
      day: "numeric",
      month: "long",
      year: "numeric",
    })
      .format(d)
      .replace(/\s*هـ$/, "");
  } catch {
    hijri = "";
  }
  return { greg, hijri };
}

export type Place = "sharm" | "hurghada" | "makkah" | "sahel" | "aswan" | "giza" | "other";
export const PLACES: Record<Place, { label: string; image: string }> = {
  sharm: { label: "شرم الشيخ", image: "/brand/sharm.jpg" },
  hurghada: { label: "الغردقة والبحر الأحمر", image: "/brand/hurghada.jpg" },
  makkah: { label: "عمرة وحج", image: "/brand/makkah.jpg" },
  sahel: { label: "الساحل الشمالي", image: "/brand/sahel.jpg" },
  aswan: { label: "الأقصر وأسوان", image: "/brand/aswan.jpg" },
  giza: { label: "القاهرة والجيزة", image: "/brand/giza.jpg" },
  other: { label: "وجهات تانية", image: "/brand/lobby.jpg" },
};

const RULES: [Place, RegExp][] = [
  ["makkah", /مكة|مكه|المدينة|المدينه|عمرة|عمره|حج|makkah|mecca|madinah|umrah|hajj/i],
  ["sharm", /شرم|دهب|نويبع|طابا|سيناء|كاترين|sharm|dahab|sinai/i],
  [
    "hurghada",
    /غردقة|غردقه|الجونة|سهل حشيش|مكادي|سفاجا|مرسى علم|القصير|hurghada|gouna|makadi|marsa/i,
  ],
  [
    "sahel",
    /الساحل|العلمين|مطروح|سيدي عبد الرحمن|الإسكندرية|الاسكندرية|alamein|sahel|north coast|alexandria/i,
  ],
  ["aswan", /أسوان|اسوان|الأقصر|الاقصر|نيلية|aswan|luxor/i],
  ["giza", /القاهرة|القاهره|الجيزة|الجيزه|cairo|giza/i],
];

/** Which picture / bucket a booking belongs to, from its title, subtitle and service kind. */
export function placeOf(r: {
  title?: string | null;
  subtitle?: string | null;
  service_kind?: string | null;
}): Place {
  if (r.service_kind === "umrah" || r.service_kind === "hajj") return "makkah";
  const text = `${r.title ?? ""} ${r.subtitle ?? ""}`;
  for (const [p, re] of RULES) if (re.test(text)) return p;
  return "other";
}

/** Share of live bookings per destination (most first, «other» last). */
export function destinations(groups: readonly SheetRow[]) {
  const live = groups.filter((g) => tabOf(g.section) !== "cancelled");
  const by = new Map<Place, number>();
  for (const g of live) {
    const p = placeOf(g.lead);
    by.set(p, (by.get(p) ?? 0) + 1);
  }
  const total = live.length || 1;
  return [...by.entries()]
    .map(([place, n]) => ({ place, n, share: Math.round((n / total) * 100) }))
    .sort((a, b) => (a.place === "other" ? 1 : b.place === "other" ? -1 : b.n - a.n));
}

export type RiverStation = {
  key: SectionKey;
  label: string;
  count: number;
  tone: "gold" | "red" | "teal" | "green";
};

/** The five stations of the river in booking order; «مكتملة» counts finished bookings too. */
export function river(groups: readonly SheetRow[]): RiverStation[] {
  const c: Record<string, number> = {};
  for (const g of groups) {
    const t = tabOf(g.section);
    if (t !== "cancelled") c[t] = (c[t] ?? 0) + 1;
  }
  return [
    // no «حجز مبدئي»: a booking goes to the supplier right away (owner's decision 2026-11-12)
    {
      key: "hotel",
      label: "مستني المورد",
      count: (c["hotel"] ?? 0) + (c["awaiting"] ?? 0),
      tone: "gold",
    },
    { key: "collect", label: "مطلوب تحصيل", count: c["collect"] ?? 0, tone: "red" },
    { key: "confirmed", label: "مؤكد", count: c["confirmed"] ?? 0, tone: "teal" },
    { key: "checkin", label: "وصول / تنفيذ", count: c["checkin"] ?? 0, tone: "gold" },
    { key: "done", label: "مكتملة", count: c["done"] ?? 0, tone: "green" },
  ];
}

/** Bookings arriving today; if none, the next ones coming (live only). */
export function arrivals(groups: readonly SheetRow[], today: string, limit = 4) {
  const live = groups.filter((g) => {
    const t = tabOf(g.section);
    return t !== "cancelled" && t !== "done" && g.start;
  });
  const todays = live.filter((g) => g.start === today);
  if (todays.length) return { today: true, rows: todays.slice(0, limit), total: todays.length };
  const next = live
    .filter((g) => (g.start ?? "") > today)
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  return { today: false, rows: next.slice(0, limit), total: next.length };
}

/** Money still owed on confirmed bookings, per currency. */
export function owed(groups: readonly SheetRow[]) {
  const by: Record<string, number> = {};
  for (const g of groups) {
    if (tabOf(g.section) !== "collect") continue;
    for (const m of g.money)
      if (m.outstanding > 0) by[m.currency] = (by[m.currency] ?? 0) + m.outstanding;
  }
  return by;
}
