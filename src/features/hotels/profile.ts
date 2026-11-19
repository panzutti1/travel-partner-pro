// «صفحة الفندق للعرض»: pure helpers — the amenities list, reading a Google Maps link, and how complete
// the page is. The server keeps only amenity keys; labels and groups live here.

export type HotelPhoto = {
  id: string;
  path: string;
  caption: string;
  room_type_id: string | null;
  room: string | null;
  sort_no: number;
};
export type HotelProfileRoom = {
  room_type_id: string;
  code: string;
  name: string;
  max_adults: number | null;
  max_children: number | null;
  notes: string;
};
export type HotelProfile = {
  id: string;
  code: string;
  name: string;
  stars: number | null;
  address: string;
  phone: string;
  destination: string | null;
  governorate: string | null;
  cover_path: string | null;
  rules: string;
  description: string;
  highlights: string;
  amenities: string[];
  latitude: number | null;
  longitude: number | null;
  map_url: string;
  check_in_time: string;
  check_out_time: string;
  can_edit: boolean;
  photos: HotelPhoto[];
  rooms: HotelProfileRoom[];
  /** the booking-site page on the B2B website (see web-extra.ts) */
  web_extra: Record<string, unknown>;
};

export type AmenityGroup = { key: string; label: string; items: { key: string; label: string }[] };

/** What contracting ticks; grouped like a booking site. */
export const AMENITY_GROUPS: AmenityGroup[] = [
  {
    key: "popular",
    label: "الأساسيات",
    items: [
      { key: "wifi", label: "واي فاي مجاني" },
      { key: "ac", label: "تكييف" },
      { key: "heating", label: "تدفئة" },
      { key: "parking", label: "جراج / موقف عربيات" },
      { key: "elevator", label: "أسانسير" },
      { key: "reception_24h", label: "استقبال 24 ساعة" },
      { key: "nonsmoking", label: "غرف لغير المدخنين" },
      { key: "accessible", label: "مناسب لذوي الهمم" },
      { key: "ev_charging", label: "شحن سيارات كهربائية" },
      { key: "pets", label: "يسمح بالحيوانات الأليفة" },
      { key: "luggage", label: "حفظ الشنط" },
      { key: "concierge", label: "كونسيرج" },
    ],
  },
  {
    key: "water",
    label: "البحر وحمامات السباحة",
    items: [
      { key: "beach", label: "شاطئ خاص" },
      { key: "sea_view", label: "إطلالة على البحر" },
      { key: "pool", label: "حمام سباحة" },
      { key: "heated_pool", label: "حمام سباحة مدفّأ" },
      { key: "kids_pool", label: "حمام سباحة أطفال" },
      { key: "aqua_park", label: "أكوا بارك" },
      { key: "diving", label: "غطس" },
      { key: "snorkeling", label: "سنوركلينج" },
      { key: "private_pier", label: "رصيف / مرسى خاص" },
      { key: "water_sports", label: "رياضات مائية" },
      { key: "jacuzzi", label: "جاكوزي" },
      { key: "sunset_view", label: "إطلالة على الغروب" },
    ],
  },
  {
    key: "food",
    label: "الأكل والشرب",
    items: [
      { key: "restaurant", label: "مطعم" },
      { key: "buffet", label: "بوفيه مفتوح" },
      { key: "cafe", label: "كافيه" },
      { key: "bar", label: "بار" },
      { key: "room_service", label: "خدمة غرف" },
      { key: "dry", label: "بدون كحول" },
      { key: "all_inclusive", label: "شامل كليًا" },
      { key: "breakfast", label: "إفطار" },
      { key: "a_la_carte", label: "مطاعم أَلا كارت" },
      { key: "pool_bar", label: "بار المسبح" },
      { key: "kids_menu", label: "منيو أطفال" },
      { key: "bbq", label: "شواء" },
      { key: "pastry", label: "حلويات ومخبوزات" },
      { key: "pizza", label: "بيتزا" },
      { key: "local_cuisine", label: "مطبخ محلي" },
      { key: "beer", label: "بيرة محلية" },
    ],
  },
  {
    key: "family",
    label: "العائلات والأطفال",
    items: [
      { key: "family_rooms", label: "غرف عائلية" },
      { key: "kids_club", label: "نادي أطفال" },
      { key: "playground", label: "ملعب أطفال" },
      { key: "animation", label: "أنيميشن وعروض" },
      { key: "babysitting", label: "رعاية أطفال" },
      { key: "teens_club", label: "نادي مراهقين" },
      { key: "baby_cot", label: "سرير أطفال" },
    ],
  },
  {
    key: "wellness",
    label: "الرياضة والاسترخاء",
    items: [
      { key: "gym", label: "جيم" },
      { key: "spa", label: "سبا" },
      { key: "sauna", label: "ساونا" },
      { key: "garden", label: "حديقة" },
      { key: "sports", label: "ملاعب (تنس / كورة)" },
      { key: "hammam", label: "حمّام تركي / مغربي" },
      { key: "massage", label: "مساج" },
      { key: "yoga", label: "يوجا" },
      { key: "bike_rental", label: "تأجير دراجات" },
      { key: "walking", label: "ممشى" },
      { key: "steam_room", label: "غرفة بخار" },
      { key: "hiking", label: "رحلات جبلية" },
    ],
  },
  {
    key: "fun",
    label: "الترفيه",
    items: [
      { key: "nightclub", label: "نايت كلوب / ديسكو" },
      { key: "live_music", label: "موسيقى حية" },
      { key: "shows", label: "عروض ليلية" },
      { key: "game_room", label: "غرفة ألعاب" },
      { key: "library", label: "مكتبة" },
    ],
  },
  {
    key: "services",
    label: "الخدمات",
    items: [
      { key: "airport_shuttle", label: "توصيل من وإلى المطار" },
      { key: "laundry", label: "مغسلة" },
      { key: "meeting_rooms", label: "قاعات اجتماعات" },
      { key: "shops", label: "محلات داخل الفندق" },
      { key: "excursions", label: "رحلات من الفندق" },
      { key: "doctor", label: "طبيب" },
      { key: "pharmacy", label: "صيدلية" },
      { key: "business_center", label: "بيزنس سنتر" },
      { key: "car_rental", label: "تأجير سيارات" },
      { key: "tour_desk", label: "مكتب رحلات" },
      { key: "safe_reception", label: "خزنة في الاستقبال" },
      { key: "wedding", label: "حفلات وأفراح" },
      { key: "ironing", label: "كي الملابس" },
    ],
  },
  {
    key: "room",
    label: "جوه الغرفة",
    items: [
      { key: "tv", label: "تليفزيون" },
      { key: "minibar", label: "ميني بار / تلاجة" },
      { key: "safe", label: "خزنة" },
      { key: "balcony", label: "بلكونة" },
      { key: "kettle", label: "كاتل شاي وقهوة" },
      { key: "hairdryer", label: "سشوار" },
      { key: "shower", label: "دُش" },
      { key: "bathtub", label: "بانيو" },
      { key: "room_fan", label: "مروحة" },
      { key: "sofa", label: "ركنة / أنتريه" },
      { key: "desk", label: "مكتب" },
      { key: "phone", label: "تليفون" },
      { key: "connecting", label: "غرف متصلة" },
      { key: "terrace", label: "تراس" },
      { key: "snow", label: "تكييف مركزي" },
      { key: "view_room", label: "إطلالة مميزة" },
    ],
  },
];

export const AMENITY_LABEL: Record<string, string> = Object.fromEntries(
  AMENITY_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label])),
);

/** The hotel's amenities grouped for display, in the list's order (unknown keys dropped). */
export function groupAmenities(keys: readonly string[]) {
  const on = new Set(keys);
  return AMENITY_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => on.has(i.key)) })).filter(
    (g) => g.items.length > 0,
  );
}

const okLat = (n: number) => Number.isFinite(n) && n >= -90 && n <= 90;
const okLng = (n: number) => Number.isFinite(n) && n >= -180 && n <= 180;
const pair = (a: string, b: string) => {
  const lat = Number(a);
  const lng = Number(b);
  return okLat(lat) && okLng(lng)
    ? { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }
    : null;
};

/**
 * Coordinates from what contracting pastes: a Google Maps link (…/@27.25,33.81,15z, ?q=27.25,33.81,
 * !3d27.25!4d33.81, ll=…) or plain «27.2579, 33.8116». Short links (maps.app.goo.gl) carry no
 * coordinates: null — they are kept as a link only.
 */
export function parseLocation(text: string): { lat: number; lng: number } | null {
  const s = decodeURIComponent((text ?? "").trim());
  if (!s) return null;
  const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`[?&](?:q|query|ll|destination|center)=${num},\\s*${num}`),
    new RegExp(`^${num}\\s*[,،\\s]\\s*${num}$`),
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const p = pair(m[1]!, m[2]!);
      if (p) return p;
    }
  }
  return null;
}

export const mapEmbedUrl = (lat: number, lng: number) =>
  `https://maps.google.com/maps?q=${lat},${lng}&z=15&output=embed`;
export const mapOpenUrl = (p: Pick<HotelProfile, "latitude" | "longitude" | "map_url">) =>
  p.latitude !== null && p.longitude !== null
    ? `https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`
    : p.map_url || null;

/** What's still missing for a good display page (contracting sees it as a checklist). */
export function completeness(
  p: Pick<
    HotelProfile,
    "description" | "amenities" | "photos" | "latitude" | "map_url" | "check_in_time"
  >,
) {
  const items = [
    { key: "photos", label: "5 صور على الأقل", done: p.photos.length >= 5 },
    { key: "description", label: "وصف الفندق", done: p.description.trim().length >= 40 },
    { key: "amenities", label: "المميزات والخدمات", done: p.amenities.length >= 3 },
    { key: "location", label: "الموقع على الخريطة", done: p.latitude !== null || p.map_url !== "" },
    { key: "times", label: "ميعاد الدخول والخروج", done: p.check_in_time !== "" },
  ];
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

/** Photos of one room type (for the rooms list), then the rest of the hotel. */
export function roomPhotos(photos: readonly HotelPhoto[], roomTypeId: string) {
  return photos.filter((p) => p.room_type_id === roomTypeId);
}

/** Moves one photo up / down in the order; returns the new id order. */
export function movePhoto(ids: readonly string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const out = [...ids];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Normalises the server json. */
export function readProfile(v: unknown): HotelProfile {
  const o = (v ?? {}) as Record<string, unknown>;
  const n = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
  return {
    id: String(o["id"] ?? ""),
    code: String(o["code"] ?? ""),
    name: String(o["name"] ?? ""),
    stars: n(o["stars"]),
    address: String(o["address"] ?? ""),
    phone: String(o["phone"] ?? ""),
    destination: (o["destination"] as string | null) ?? null,
    governorate: (o["governorate"] as string | null) ?? null,
    cover_path: (o["cover_path"] as string | null) ?? null,
    rules: String(o["rules"] ?? ""),
    description: String(o["description"] ?? ""),
    highlights: String(o["highlights"] ?? ""),
    amenities: Array.isArray(o["amenities"]) ? (o["amenities"] as string[]) : [],
    latitude: n(o["latitude"]),
    longitude: n(o["longitude"]),
    map_url: String(o["map_url"] ?? ""),
    check_in_time: String(o["check_in_time"] ?? ""),
    check_out_time: String(o["check_out_time"] ?? ""),
    can_edit: Boolean(o["can_edit"]),
    web_extra:
      o["web_extra"] && typeof o["web_extra"] === "object"
        ? (o["web_extra"] as Record<string, unknown>)
        : {},
    photos: Array.isArray(o["photos"]) ? (o["photos"] as HotelPhoto[]) : [],
    rooms: Array.isArray(o["rooms"])
      ? (o["rooms"] as HotelProfileRoom[]).map((r) => ({
          ...r,
          max_adults: n(r.max_adults),
          max_children: n(r.max_children),
          notes: r.notes ?? "",
        }))
      : [],
  };
}
