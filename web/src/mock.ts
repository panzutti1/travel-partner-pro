// Preview-only data (VITE_MOCK=1): captured from the system's demo hotels / programs / day trips through the
// real web_* functions inside a rolled-back transaction (2026-11-17). Never part of the live build.
import type {
  CatalogHotel, Catalog, HotelItem, OfferItem, Quote, SubmitResult } from "./api";

const ROOMS = {
  tbl: {
    id: "4ee4426d-4f8f-450c-a524-bd99a9c700c1",
    code: "TBL",
    name: "تربل",
    occupancy: 3,
    max_children: 2,
  },
  dbl: {
    id: "5e049137-3f7e-49cf-8bc2-5f3275cd0bbb",
    code: "DBL",
    name: "دبل",
    occupancy: 2,
    max_children: 2,
  },
  sgl: {
    id: "e1eafb04-4bea-4ae6-b2ec-e87e51bebbd7",
    code: "SGL",
    name: "سنجل",
    occupancy: 1,
    max_children: 2,
  },
};
const AMEN = [
  "wifi",
  "ac",
  "parking",
  "elevator",
  "reception_24h",
  "beach",
  "sea_view",
  "pool",
  "kids_pool",
  "aqua_park",
  "diving",
  "restaurant",
  "buffet",
  "cafe",
  "bar",
  "room_service",
  "family_rooms",
  "kids_club",
  "animation",
  "gym",
  "spa",
  "sauna",
  "airport_shuttle",
  "laundry",
  "tv",
  "minibar",
  "safe",
  "balcony",
];

const catalog: Catalog = {
  hotels: [
    {
      slug: "steigenberger-aldau-demo",
      featured: true,
      name: "Steigenberger Aldau Demo",
      city: "الغردقة",
      stars: 5,
      highlights: "شاطئ رملي خاص وشعاب مرجانية على بعد خطوات، وأكوا بارك للأطفال",
      cover: "static:brand/hurghada.jpg",
      from: { price: 2250, currency: "EGP", meal_plan: "BB" },
    },
    {
      slug: "rixos-seagate-demo",
      featured: true,
      name: "Rixos Seagate Demo",
      city: "شرم الشيخ",
      stars: 5,
      highlights: "إقامة شاملة على شاطئ خاص بخليج نبق مع مطاعم متنوعة وسبا",
      cover: "static:brand/sharm.jpg",
      from: { price: 2940, currency: "EGP", meal_plan: "BB" },
    },
    {
      slug: "marriott-mena-house-demo",
      featured: true,
      name: "Marriott Mena House Demo",
      city: "الجيزة",
      stars: 5,
      highlights: "إطلالة مباشرة على الأهرامات وحدائق تاريخية",
      cover: "static:brand/giza.jpg",
      from: { price: 3630, currency: "EGP", meal_plan: "BB" },
    },
    {
      slug: "jaz-little-venice-demo",
      featured: true,
      name: "Jaz Little Venice Demo",
      city: "العين السخنة",
      stars: 5,
      highlights: "قريب من القاهرة، تصميم مستوحى من فينيسيا وشاطئ خاص",
      cover: "static:brand/sahel.jpg",
      from: { price: 1820, currency: "EGP", meal_plan: "BB" },
    },
    {
      slug: "siva-port-ghalib-demo",
      featured: true,
      name: "Siva Port Ghalib Demo",
      city: "مرسى علم",
      stars: 4,
      highlights: "مناسب للغطس والسنوركلينج ويقع بجوار مارينا ميناء غالب",
      cover: "static:brand/sinai.jpg",
      from: { price: 1470, currency: "EGP", meal_plan: "BB" },
    },
    {
      slug: "tolip-el-galala-demo",
      featured: true,
      name: "Tolip El Galala Demo",
      city: "الجلالة",
      stars: 4,
      highlights: "إطلالة بانورامية على البحر من هضبة الجلالة وأجواء معتدلة",
      cover: "static:brand/aswan.jpg",
      from: { price: 1300, currency: "EGP", meal_plan: "BB" },
    },
  ],
  offers: [
    {
      slug: "umrah-74e864",
      featured: false,
      kind: "umrah",
      title: "عمرة 3 يناير (15 يوم)",
      currency: "EGP",
      valid_from: "2027-01-03",
      valid_to: null,
      pricing: "person",
      description: "برنامج عمرة كامل بالطيران والفنادق والتأشيرة، بإشراف من القاهرة.",
      cover: "static:brand/makkah.jpg",
      days: 15,
      nights: 14,
      weekdays: null,
      start_time: null,
      destination: null,
      from_price: 43260,
    },
    {
      slug: "umrah-79c558",
      featured: false,
      kind: "umrah",
      title: "عرض العمرة المثالي 10 أيام",
      currency: "EGP",
      valid_from: "2026-12-20",
      valid_to: null,
      pricing: "person",
      description: "برنامج عمرة كامل بالطيران والفنادق والتأشيرة، بإشراف من القاهرة.",
      cover: "static:day_makkah",
      days: 10,
      nights: 9,
      weekdays: null,
      start_time: null,
      destination: null,
      from_price: 38640,
    },
    {
      slug: "trip-a6b235",
      featured: false,
      kind: "daytrip",
      title: "جزيرة الجفتون باليخت — Demo",
      currency: "EGP",
      valid_from: null,
      valid_to: null,
      pricing: "person",
      description: "رحلة يوم كاملة شاملة الانتقالات والغدا.",
      cover: "static:day_yacht",
      days: null,
      nights: null,
      weekdays: [],
      start_time: "08:30",
      destination: "الغردقة — جزيرة الجفتون",
      from_price: 935,
      end_time: "16:00",
      capacity: 40,
      location: "جزيرة الجفتون — الغردقة",
      tour_type: "بحر، غطس",
      badge: "خصم 10%",
      min_age: 4,
      photos: 5,
      has_video: true,
    },
    {
      slug: "trip-c46541",
      featured: false,
      kind: "daytrip",
      title: "سفاري صحراء الغردقة بالبيتش باجي — Demo",
      currency: "EGP",
      valid_from: null,
      valid_to: null,
      pricing: "person",
      description: "رحلة يوم كاملة شاملة الانتقالات والغدا.",
      cover: "static:day_safari",
      days: null,
      nights: null,
      weekdays: [1, 2, 3, 4, 6, 7],
      start_time: "14:00",
      destination: "صحراء الغردقة",
      from_price: 715,
      end_time: "20:00",
      location: "صحراء الغردقة",
      tour_type: "مغامرة، سفاري",
      badge: "الأكثر طلبًا",
      min_age: 8,
      photos: 4,
    },
    {
      slug: "trip-dde586",
      featured: false,
      kind: "daytrip",
      title: "داي يوز شاطئ مكادي — Demo",
      currency: "EGP",
      valid_from: null,
      valid_to: null,
      pricing: "person",
      description: "رحلة يوم كاملة شاملة الانتقالات والغدا.",
      cover: "static:day_beach",
      days: null,
      nights: null,
      weekdays: [],
      start_time: "09:00",
      destination: "خليج مكادي",
      from_price: 715,
      end_time: "18:00",
      location: "خليج مكادي — الغردقة",
      tour_type: "بحر، عائلي",
      photos: 3,
    },
    {
      slug: "trip-9c31d4",
      featured: false,
      kind: "daytrip",
      title: "غطس رأس محمد — Demo",
      currency: "EGP",
      valid_from: null,
      valid_to: null,
      pricing: "person",
      description: "رحلة يوم كاملة شاملة الانتقالات والغدا.",
      cover: "static:day_lobby",
      days: null,
      nights: null,
      weekdays: [1, 3, 5, 6],
      start_time: "08:00",
      destination: "شرم الشيخ — رأس محمد",
      from_price: 858,
      end_time: "17:00",
      location: "محمية رأس محمد — شرم الشيخ",
      tour_type: "بحر، غطس",
      min_age: 10,
      photos: 4,
    },
  ],
};

const DESC: Record<string, [string, string, string, number, number]> = {
  "steigenberger-aldau-demo": [
    "منتجع شاطئي من فئة الخمس نجوم على خليج هادئ في الغردقة، يجمع بين الرمال الذهبية والشعاب المرجانية القريبة من الشاطئ. يضم حمامات سباحة متعددة وأكوا بارك للأطفال ومطاعم تقدم أكلات مصرية وعالمية بنظام البوفيه المفتوح، مع نادي أطفال وبرنامج ترفيه يومي. الغرف واسعة بإطلالة على البحر أو الحدائق، ومناسبة جدًا للعائلات والمجموعات.",
    "منطقة الدهار، الغردقة، البحر الأحمر",
    "14:00",
    27.176,
    33.842,
  ],
  "rixos-seagate-demo": [
    "منتجع فاخر على خليج نبق في شرم الشيخ بنظام الإقامة الشاملة، يطل على البحر الأحمر بشاطئ رملي طويل وشعاب مرجانية ساحرة. يقدم مجموعة من المطاعم المتخصصة وحمامات السباحة الواسعة ونادي الأطفال وسبا متكامل، مع برنامج ترفيهي يومي وأنشطة مائية للغطس والسنوركلينج.",
    "خليج نبق، شرم الشيخ، جنوب سيناء",
    "14:00",
    27.947,
    34.359,
  ],
  "marriott-mena-house-demo": [
    "فندق تاريخي فاخر بحدائق واسعة وإطلالة مباشرة على أهرامات الجيزة من الغرف والمطاعم وحمام السباحة. يجمع بين الطابع الملكي القديم وخدمات الفنادق الحديثة، ويضم مطاعم راقية وبارًا وسبا وجيمًا. مناسب لرحلات السياحة الثقافية والمؤتمرات والمناسبات الخاصة.",
    "شارع الأهرام، الجيزة",
    "15:00",
    29.9886,
    31.174,
  ],
};

const EXTRA: Record<string, Partial<CatalogHotel>> = {
  "steigenberger-aldau-demo": { property_type: "resort", beach_note: "شاطئ خاص", center_distance: "5 كم من وسط البلد", location_note: "على البحر مباشرة", photos: 6 },
  "rixos-seagate-demo": { property_type: "resort", beach_note: "شاطئ خاص", center_distance: "12 كم من خليج نعمة", location_note: "أكوا بارك كبير", photos: 6 },
  "marriott-mena-house-demo": { property_type: "hotel", center_distance: "قدام الأهرامات", location_note: "إطلالة على الهرم", photos: 6 },
};
for (const h of catalog.hotels) {
  const d = DESC[h.slug];
  Object.assign(h, {
    address: d?.[1] ?? h.city,
    amenities: AMEN,
    latitude: d?.[3] ?? 27.2,
    longitude: d?.[4] ?? 33.8,
    photos: 6,
    ...(EXTRA[h.slug] ?? {}),
  });
}
const WEB_EXTRA: NonNullable<HotelItem["web_extra"]> = {
  property_type: "resort",
  location_note: "على البحر مباشرة · 15 دقيقة من المطار",
  beach_note: "شاطئ رملي خاص",
  center_distance: "5 كم من وسط البلد",
  popular: ["pool", "beach", "wifi", "aqua_park", "spa", "parking", "restaurant", "kids_club"],
  stay_highlights: [
    { title: "مثالي للمجموعات", text: "غرف عائلية وقاعات اجتماعات" },
    { title: "فطار ممتاز", text: "بوفيه مفتوح مصري وعالمي" },
    { title: "على البحر", text: "شاطئ رملي خاص وشعاب مرجانية" },
  ],
  nearby: [
    { kind: "airport", name: "مطار الغردقة الدولي", distance: "12 كم" },
    { kind: "beach", name: "شاطئ الفندق الخاص", distance: "50 م" },
    { kind: "attraction", name: "الممشى السياحي", distance: "6 كم" },
    { kind: "attraction", name: "مارينا الغردقة", distance: "7 كم" },
    { kind: "food", name: "مطعم البحر (داخل الفندق)", distance: "0 م" },
    { kind: "food", name: "مطاعم السقالة", distance: "8 كم" },
    { kind: "transport", name: "موقف أتوبيسات جو باص", distance: "9 كم" },
  ],
  rules: {
    cancellation: "الإلغاء مجاني لحد 7 أيام قبل الوصول. بعد كده بتتحسب أول ليلة.",
    prepayment: "مفيش دفع أونلاين. فريق الحجوزات بيبعتلك طريقة الدفع بعد تأكيد التوفر.",
    children: "الأطفال من كل الأعمار مرحب بيهم.",
    age_restriction: "أقل سن للدخول 18 سنة (للي بيستلم الغرفة).",
    pets: "not_allowed",
    groups: "لحجز أكتر من 10 غرف بيطبق سياسة المجموعات — كلمنا.",
    smoking: "التدخين ممنوع في الغرف.",
    quiet_hours: "من 23:00 لـ 07:00",
    cards: ["visa", "mastercard", "meeza", "cash", "transfer"],
  },
  fine_print: "لازم بطاقة شخصية أو باسبور لكل النزلاء وقت الدخول. المصريين المتزوجين لازم يقدموا قسيمة الجواز. الحمامات السباحة بتقفل الساعة 6 المغرب.",
  faq: [
    { q: "فيه واي فاي مجاني؟", a: "أيوة، الواي فاي مجاني في كل الفندق." },
    { q: "الفندق على البحر؟", a: "أيوة، الفندق ليه شاطئ رملي خاص." },
    { q: "ينفع نعمل مؤتمر في الفندق؟", a: "أيوة، فيه قاعات اجتماعات — اكتب التفاصيل في الطلب." },
  ],
  languages: ["العربي", "الإنجليزي", "الألماني"],
  rooms: {
    "5e049137-3f7e-49cf-8bc2-5f3275cd0bbb": { size_m2: 32, beds: "سرير كبير أو سريرين", view: "إطلالة على الحديقة", description: "غرفة واسعة فيها تكييف وميني بار وتراس بإطلالة على الحديقة وحمام خاص بدش.", facilities: ["تكييف", "ميني بار", "شاشة", "حمام خاص", "تراس", "خزنة"] },
    "4ee4426d-4f8f-450c-a524-bd99a9c700c1": { size_m2: 42, beds: "سرير كبير + سرير فردي", view: "إطلالة على البحر", description: "غرفة لتلاتة أفراد بإطلالة على البحر وبلكونة.", facilities: ["تكييف", "بلكونة", "شاشة", "ميني بار", "حمام خاص"] },
  },
};

function hotel(slug: string): HotelItem | null {
  const c = catalog.hotels.find((h) => h.slug === slug);
  if (!c) return null;
  const d = DESC[slug] ?? [
    `${c.highlights ?? ""}. فندق مختار لعملاء الشركات، بسعر الشركات وتأكيد من فريق الحجوزات.`,
    c.city ?? "",
    "14:00",
    27.2,
    33.8,
  ];
  return {
    kind: "hotel",
    slug,
    name: c.name,
    stars: c.stars,
    address: d[1],
    city: c.city,
    description: d[0],
    highlights: c.highlights,
    amenities: AMEN,
    latitude: d[3],
    longitude: d[4],
    map_url: null,
    check_in_time: d[2],
    check_out_time: "12:00",
    cover: c.cover,
    photos: [
      { path: c.cover ?? "static:lobby", caption: null, room_type_id: null },
      { path: "static:lobby", caption: null, room_type_id: null },
      { path: "static:day_beach", caption: null, room_type_id: null },
      { path: "static:sahel", caption: null, room_type_id: null },
      { path: "static:day_lobby", caption: null, room_type_id: ROOMS.dbl.id },
      { path: "static:sharm", caption: null, room_type_id: null },
      { path: "static:hurghada", caption: null, room_type_id: ROOMS.tbl.id },
      { path: "static:aswan", caption: null, room_type_id: null },
      { path: "static:sinai", caption: null, room_type_id: null },
    ],
    rooms: [ROOMS.dbl, ROOMS.tbl, ROOMS.sgl],
    web_extra: WEB_EXTRA,
    child_policy: {
      max_age: 12,
      rules: [
        { child_no: 1, age_from: 0, age_to: 6, kind: "free" },
        { child_no: 1, age_from: 6, age_to: 12, kind: "pct", pct: 50 },
        { child_no: 2, age_from: 0, age_to: 12, kind: "pct", pct: 50 },
      ],
    },
    seasons: [{ meal_plan: "BB", currency: "EGP", from: "2026-04-11", to: "2027-02-25" }],
    from: c.from,
  };
}

/** Night prices per hotel (captured: dbl / tbl / sgl B2B per night). */
const NIGHT: Record<string, [number, number, number]> = {
  "steigenberger-aldau-demo": [2810, 3660, 2250],
  "rixos-seagate-demo": [3680, 4780, 2940],
  "marriott-mena-house-demo": [4540, 5900, 3630],
};

function quote(slug: string, ci: string, co: string): Quote {
  const c = catalog.hotels.find((h) => h.slug === slug);
  const base = c?.from?.price ?? 2000;
  const [d, t, s] = NIGHT[slug] ?? [Math.round(base * 1.25), Math.round(base * 1.63), base];
  const n = Math.max(1, Math.round((Date.parse(co) - Date.parse(ci)) / 864e5));
  const room = (r: typeof ROOMS.dbl, p: number) => ({
    room_type_id: r.id,
    name: r.name,
    occupancy: r.occupancy,
    max_children: r.max_children,
    on_request: false,
    total: p * n,
    per_night: p,
  });
  return {
    nights: n,
    options: [
      {
        meal_plan: "BB",
        currency: "EGP",
        rooms: [room(ROOMS.dbl, d), room(ROOMS.tbl, t), room(ROOMS.sgl, s)],
      },
      {
        meal_plan: "HB",
        currency: "EGP",
        rooms: [room(ROOMS.dbl, Math.round(d * 1.22)), room(ROOMS.tbl, Math.round(t * 1.22))],
      },
      {
        meal_plan: "AI",
        currency: "EGP",
        rooms: [room(ROOMS.dbl, Math.round(d * 1.55)), room(ROOMS.tbl, Math.round(t * 1.55)), room(ROOMS.sgl, Math.round(s * 1.5))],
      },
    ],
  };
}

const umrah = (slug: string, title: string, days: number, cover: string): OfferItem => ({
  kind: "umrah",
  slug,
  title,
  currency: "EGP",
  pricing: "person",
  valid_from: "2027-01-03",
  valid_to: null,
  details: {},
  program: {
    days,
    nights: days - 1,
    route: "القاهرة ← جدة ← المدينة ← القاهرة",
    airline: "مصر للطيران",
    includes: ["تذكرة طيران", "إقامة فندقية", "نقل", "مزارات", "إشراف", "تأشيرة + باركود", "هدايا"],
    papers: [
      "جواز سفر صالح لمدة لا تقل عن 6 أشهر من تاريخ السفر",
      "صورة خلفية بيضاء",
      "تصريح السفر لمن هو في سن التجنيد والطلب",
    ],
    child_age: "2 – 11.9",
    options: [
      {
        name: "اقتصادي بالباص",
        stays: [
          { city: "مكة المكرمة", nights: 11, hotel: "منازل العين - أجياد", note: "بالباص" },
          {
            city: "المدينة المنورة",
            nights: 3,
            hotel: "وادي السفراء أو ما يماثله",
            note: "خارج المركزية",
          },
        ],
      },
      {
        name: "اقتصادي — المدينة مركزية",
        stays: [
          { city: "مكة المكرمة", nights: 11, hotel: "منازل العين - أجياد" },
          { city: "المدينة المنورة", nights: 3, hotel: "المختارة الغربي أو ما يماثله" },
        ],
      },
      {
        name: "مشي بدون باص",
        stays: [
          {
            city: "مكة المكرمة",
            nights: 11,
            hotel: "أنوار الضيافة - منطقة الغزة",
            note: "مشي بدون باص",
          },
          { city: "المدينة المنورة", nights: 3, hotel: "المختارة الغربي أو ما يماثله" },
        ],
      },
    ],
  },
  web: {
    description: "برنامج عمرة كامل بالطيران والفنادق والتأشيرة، بإشراف من القاهرة.",
    photos: [cover, "static:day_makkah"],
    visa: "تأشيرة عمرة + باركود",
    supervisor: "مشرف من القاهرة",
    departures: [
      { date: "2027-01-01", seats: 18 },
      { date: "2027-01-16", seats: 6 },
      { date: "2026-12-17", full: true },
    ],
    itinerary: [
      {
        day: 1,
        title: "السفر من القاهرة لجدة",
        text: "التجمع في مطار القاهرة قبل الرحلة بـ 4 ساعات.",
      },
      { day: 2, title: "أداء العمرة", text: "مع المشرف بعد الوصول للفندق." },
    ],
    flights: [
      { leg: "go", from: "القاهرة", to: "جدة", time: "04:30", flight_no: "MS 643" },
      { leg: "back", from: "المدينة", to: "القاهرة", time: "18:10", flight_no: "MS 676" },
    ],
    cancellation:
      "الإلغاء قبل الطيران بـ 21 يوم برسوم 2000 ج للفرد، بعد كده حسب شروط الطيران والفنادق.",
  },
  prices: {
    child: 29400,
    infant: 17850,
    options: [
      { quad: 43260, double: 53550, triple: 46725 },
      { quad: 45360, double: 57750, triple: 49350 },
      { quad: 46305, double: 58800, triple: 50400 },
    ],
  },
  from_price: 43260,
});

const trip = (slug: string): OfferItem | null => {
  const c = catalog.offers.find((o) => o.slug === slug);
  if (!c) return null;
  const yacht = slug === "trip-a6b235";
  return {
    kind: "daytrip",
    slug,
    title: c.title,
    currency: "EGP",
    pricing: "person",
    valid_from: null,
    valid_to: null,
    details: {},
    program: {
      days: c.weekdays ?? [],
      destination: c.destination ?? "",
      start_time: c.start_time ?? "",
      end_time: yacht ? "16:00" : "20:00",
      meeting_point: yacht ? "مارينا الغردقة" : "",
      child_age: "6 – 11",
      includes: yacht
        ? ["غدا", "مشروبات", "سنوركل", "جاكيت نجاة"]
        : ["نقل من الفندق", "عشا بدوي", "مشروبات", "عرض فلكلور"],
      excludes: yacht ? ["رسوم المارينا 50 جنيه", "التصوير"] : ["تصوير بالدرون"],
      pickups: yacht
        ? [
            { name: "فندق الشيراتون", time: "07:45" },
            { name: "ميدان الدهار", time: "08:00" },
          ]
        : [
            { name: "فنادق السهل حشيش", time: "13:15" },
            { name: "فنادق الممشى السياحي", time: "13:40" },
          ],
      options: yacht
        ? [
            { name: "بدون نقل", per: "person" },
            { name: "شامل النقل من الفندق", per: "person" },
            { name: "يخت خاص (لحد 12 فرد)", per: "booking" },
          ]
        : [
            { name: "باجي لفردين", per: "person" },
            { name: "باجي لفرد واحد", per: "person" },
          ],
    },
    web: {
      description: yacht
        ? "يوم كامل على يخت في البحر الأحمر لجزيرة الجفتون: سنوركل على الشعاب المرجانية، سباحة في المية الفيروزي، وغدا على المركب. مناسبة لفرق العمل والعائلات، ومعانا منقذ ومدرب طول الرحلة."
        : (c.description ?? ""),
      photos: [c.cover ?? "static:day_yacht", "static:day_beach", "static:sharm", "static:hurghada", "static:sahel"],
      tour_type: c.tour_type ?? "",
      location: c.location ?? "",
      ...(c.min_age != null ? { min_age: c.min_age } : {}),
      ...(c.badge != null ? { badge: c.badge } : {}),
      map_url: "https://maps.app.goo.gl/",
      ...(yacht ? { video_url: "https://youtu.be/dQw4w9WgXcQ" } : {}),
      features: yacht
        ? ["سنوركل ومعدات", "غدا بحري", "منقذ ومدرب", "تواليت ودش على المركب", "تصوير تحت المية (اختياري)", "جاكيت نجاة لكل فرد"]
        : ["باجي لكل فردين", "مرشد بدوي", "عشا بدوي", "عرض فلكلور", "مشاهدة النجوم"],
      faq: [
        { q: "الرحلة مناسبة للي مبيعرفش يعوم؟", a: "أيوة، فيه جاكيت نجاة ومنقذ، وتقدر تفضل على المركب." },
        { q: "ينفع نحجز يخت خاص للشركة؟", a: "أيوة، اختار «يخت خاص» من الاختيارات أو اكتب عدد فريقك في الطلب." },
        { q: "الأسعار شاملة الضرايب؟", a: "الأسعار المعروضة أسعار شركات نهائية، ماعدا رسوم المارينا لو مكتوبة في «مش شامل»." },
      ],
      bring: "مايوه، فوطة، كريم شمس، كاش للمصاريف الشخصية",
      cancellation: "إلغاء مجاني قبل 24 ساعة",
      itinerary: [
        { title: "التجمع والانطلاق", text: "الأتوبيس بيعدي على الفنادق، والتجمع في المرسى قبل الإبحار بربع ساعة." },
        {
          title: yacht ? "أول وقفة سنوركل" : "قيادة الباجي",
          text: yacht ? "ساعة سنوركل على الشعاب المرجانية مع المدرب." : "ساعة ونص في الصحرا مع المرشد لحد القرية البدوية.",
        },
        {
          title: yacht ? "جزيرة الجفتون والغدا" : "القرية البدوية والعشا",
          text: yacht ? "سباحة على شط الجزيرة وغدا بحري على المركب." : "شاي بدوي، عرض فلكلور، عشا ومشاهدة النجوم.",
        },
        { title: "الرجوع", text: "الرجوع للمرسى والتوصيل للفنادق." },
      ],
    },
    prices: yacht
      ? {
          options: [
            { adult: 935, child: 440, infant: 0 },
            { adult: 1155, child: 572, infant: 0 },
            { group: 14850 },
          ],
        }
      : {
          options: [
            { adult: 715, child: 352, infant: 0 },
            { adult: 990, infant: 0 },
          ],
        },
    from_price: c.from_price,
  };
};

const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
let n = 41;
export const mock = {
  getCatalog: () => wait(catalog),
  getItem: (kind: string, slug: string) =>
    wait(
      kind === "hotel"
        ? hotel(slug)
        : slug.startsWith("umrah")
          ? umrah(
              slug,
              catalog.offers.find((o) => o.slug === slug)?.title ?? "",
              slug === "umrah-79c558" ? 10 : 15,
              "static:brand/makkah.jpg",
            )
          : trip(slug),
    ),
  getHotelQuote: (slug: string, ci: string, co: string) => wait(quote(slug, ci, co)),
  submitRequest: (): Promise<SubmitResult> => wait({ ref: `WR-26-000${n++}`, quoted: {} }),
};
