// Hotel search in «إنشاء حجز»: Arabic-tolerant text match (أ/ا، ة/ه، ى/ي، tashkeel) plus filters
// by city, stars, how we buy the hotel (مباشر / وسيط) and meal plan, and a sort order.
import type { BookingSources } from "./api";

export type Channel = "direct" | "intermediary";
export type HotelAgent = { id: string; name: string; contact: string; phone: string };
export type HotelChannel = { channel: Channel; agent: HotelAgent | null };

export type SearchHotel = {
  id: string;
  name: string;
  stars: number | null;
  destination: string | null;
  governorate: string | null;
  address?: string | null;
  from_price: number | null;
  meals: string[];
};

export type HotelFilters = {
  q: string;
  city: string; // '' = all
  stars: number; // 0 = all, else exactly
  channel: "" | Channel;
  meal: string; // '' = all
  sort: "cheap" | "dear" | "name" | "stars";
};

export const NO_FILTERS: HotelFilters = {
  q: "",
  city: "",
  stars: 0,
  channel: "",
  meal: "",
  sort: "cheap",
};

/** Folds the spellings people mix up when typing Arabic, and case. */
export function fold(s: string) {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

/** How each hotel is bought, by hotel id (from hotel_booking_sources). */
export function channelsById(src: BookingSources | undefined) {
  const m = new Map<string, HotelChannel>();
  for (const h of src?.hotels ?? [])
    m.set(h.id, {
      channel: h.channel === "intermediary" ? "intermediary" : "direct",
      agent: h.agent ?? null,
    });
  return m;
}

export const cityOf = (h: SearchHotel) => h.destination || h.governorate || "";

/** Cities with how many hotels each, most first. */
export function cityCounts(list: readonly SearchHotel[]) {
  const m = new Map<string, number>();
  for (const h of list) {
    const c = cityOf(h);
    if (c) m.set(c, (m.get(c) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"));
}

export function filterHotels<T extends SearchHotel>(
  list: readonly T[],
  f: HotelFilters,
  channels: Map<string, HotelChannel>,
): T[] {
  const words = fold(f.q).split(" ").filter(Boolean);
  const out = list.filter((h) => {
    const ch = channels.get(h.id);
    if (f.city && cityOf(h) !== f.city) return false;
    if (f.stars && (h.stars ?? 0) !== f.stars) return false;
    if (f.channel && (ch?.channel ?? "direct") !== f.channel) return false;
    if (f.meal && !h.meals.includes(f.meal)) return false;
    if (!words.length) return true;
    const hay = fold(
      [h.name, h.destination, h.governorate, h.address, ch?.agent?.name].filter(Boolean).join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
  const price = (h: T) => h.from_price ?? null;
  return out.sort((a, b) => {
    switch (f.sort) {
      case "dear":
        return (price(b) ?? -1) - (price(a) ?? -1);
      case "name":
        return a.name.localeCompare(b.name, "ar");
      case "stars":
        return (b.stars ?? 0) - (a.stars ?? 0) || (price(a) ?? 1e12) - (price(b) ?? 1e12);
      default:
        return (price(a) ?? 1e12) - (price(b) ?? 1e12);
    }
  });
}

export const activeFilters = (f: HotelFilters) =>
  [f.city, f.stars, f.channel, f.meal].filter(Boolean).length;
