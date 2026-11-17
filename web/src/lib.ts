// Pure helpers of the B2B site: words in both languages, money, image URLs, offer prices.
// The server prices everything; the page only previews a total before the request is sent.

export type Lang = "ar" | "en";

export const MEAL: Record<string, [string, string]> = {
  "": ["حسب الفندق", "As per hotel"],
  RO: ["إقامة فقط", "Room only"],
  BB: ["إفطار", "Breakfast"],
  HB: ["نصف إقامة", "Half board"],
  FB: ["إقامة كاملة", "Full board"],
  AI: ["شامل كليًا", "All inclusive"],
};
export const mealLabel = (code: string | null | undefined, lang: Lang) =>
  (MEAL[code ?? ""] ?? [code ?? "", code ?? ""])[lang === "ar" ? 0 : 1];

export const KIND: Record<string, [string, string]> = {
  umrah: ["عمرة", "Umrah"],
  hajj: ["حج", "Hajj"],
  daytrip: ["رحلة يوم", "Day trip"],
  transport: ["نقل", "Transport"],
  flight: ["طيران", "Flights"],
  visa: ["تأشيرة", "Visa"],
  other: ["خدمة", "Service"],
};
export const kindLabel = (k: string, lang: Lang) => (KIND[k] ?? [k, k])[lang === "ar" ? 0 : 1];

/** Offer groups of the site's menu. */
export const GROUPS = {
  pilgrimage: ["umrah", "hajj"],
  trips: ["daytrip"],
  transport: ["transport", "flight", "visa", "other"],
} as const;
export type Group = keyof typeof GROUPS;
export const groupOf = (kind: string): Group =>
  (Object.keys(GROUPS) as Group[]).find((g) => (GROUPS[g] as readonly string[]).includes(kind)) ??
  "transport";

const CUR: Record<string, [string, string]> = {
  EGP: ["ج", "EGP"],
  USD: ["$", "USD"],
  SAR: ["ر.س", "SAR"],
  EUR: ["€", "EUR"],
};
export function money(
  n: number | null | undefined,
  cur: string | null | undefined,
  lang: Lang,
): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  const v = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US", {
    maximumFractionDigits: 0,
  }).format(n);
  const c = (CUR[cur ?? ""] ?? [cur ?? "", cur ?? ""])[lang === "ar" ? 0 : 1];
  return lang === "ar" ? `${v} ${c}` : `${c} ${v}`;
}

export function nightsBetween(a: string, b: string): number {
  const d = (Date.parse(b) - Date.parse(a)) / 864e5;
  return Number.isFinite(d) ? Math.round(d) : 0;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function todayCairo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

export function shortDate(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

/** Bundled pictures (respects the build base, so the preview page works from any folder). */
export const img = (name: string) => `${import.meta.env.BASE_URL}img/${name}`;

const BRAND = [
  "aswan",
  "giza",
  "hurghada",
  "lobby",
  "makkah",
  "nile",
  "sahel",
  "sharm",
  "sinai",
  "day_beach",
  "day_lobby",
  "day_makkah",
  "day_safari",
  "day_yacht",
];
/** A photo path from the system → a URL: storage paths, the system's bundled pictures, or a fallback. */
export function photoUrl(
  base: string,
  bucket: "hotel-photos" | "offer-photos",
  path: string | null | undefined,
): string {
  if (!path) return img("lobby.jpg");
  if (path.startsWith("http")) return path;
  if (path.startsWith("static:")) {
    const name =
      path
        .slice(7)
        .split("/")
        .pop()
        ?.replace(/\.\w+$/, "") ?? "";
    return img(BRAND.includes(name) ? `${name}.jpg` : "lobby.jpg");
  }
  return `${base}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** The kind's fallback picture when an offer has no photo yet. */
export const kindImage = (kind: string) =>
  img(
    kind === "umrah" || kind === "hajj"
      ? "makkah.jpg"
      : kind === "daytrip"
        ? "day_yacht.jpg"
        : "nile.jpg",
  );

export type OfferPrices = {
  price?: number;
  child?: number;
  infant?: number;
  options?: Partial<
    Record<"double" | "triple" | "quad" | "adult" | "child" | "infant" | "group", number>
  >[];
};

export type OfferPick = {
  option: number;
  double: number;
  triple: number;
  quad: number;
  adult: number;
  child: number;
  infant: number;
  persons: number;
};
export const emptyPick = (): OfferPick => ({
  option: 0,
  double: 0,
  triple: 0,
  quad: 0,
  adult: 0,
  child: 0,
  infant: 0,
  persons: 1,
});

/** Mirror of ops_private.web_offer_quote: {total} or null = «عند الطلب». */
export function offerTotal(
  kind: string,
  pricing: string,
  p: OfferPrices | null,
  pick: OfferPick,
): number | null {
  if (!p) return null;
  if (kind === "umrah" || kind === "hajj" || kind === "daytrip") {
    const o = p.options?.[pick.option];
    if (!o) return null;
    if (kind === "daytrip" && o.group !== undefined) return o.group;
    let t = 0;
    const keys =
      kind === "daytrip"
        ? (["adult", "child", "infant"] as const)
        : (["double", "triple", "quad"] as const);
    for (const k of keys) {
      if (!pick[k]) continue;
      const v = o[k];
      if (v === undefined) return null;
      t += pick[k] * v;
    }
    if (kind !== "daytrip") {
      for (const k of ["child", "infant"] as const) {
        if (!pick[k]) continue;
        const v = p[k];
        if (v === undefined) return null;
        t += pick[k] * v;
      }
    }
    return t;
  }
  if (p.price === undefined) return null;
  return pricing === "booking" ? p.price : p.price * Math.max(1, pick.persons);
}

/** Head count of a pick (for the request summary). */
export function pickPeople(kind: string, pick: OfferPick): number {
  if (kind === "umrah" || kind === "hajj")
    return pick.double + pick.triple + pick.quad + pick.child + pick.infant;
  if (kind === "daytrip") return pick.adult + pick.child + pick.infant;
  return pick.persons;
}

export function validPhone(s: string): boolean {
  const d = s.replace(/\D/g, "");
  return d.length >= 8 && d.length <= 15;
}

/** Arabic-tolerant fold for search (أ/ا، ة/ه، ى/ي، tashkeel, case). */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

/** ISO weekday 1 = Monday … 7 = Sunday. */
export function weekdayName(d: number, lang: Lang): string {
  const ar = ["الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت", "الحد"];
  const en = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return (lang === "ar" ? ar : en)[d - 1] ?? "";
}
