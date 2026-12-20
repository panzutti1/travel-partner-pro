// Preview data only (local checks and screenshots: ?mock or VITE_MOCK=1). Never used by the live site's data path
// unless the Supabase settings are missing. Values are illustrative, like the owner's reference.
import type { SiteCatalog } from "../../src/features/corporate/model";

const img = (f: string) => `${import.meta.env.BASE_URL}img/${f}`;
const y = new Date().getFullYear();
const d = (m: number, day: number, yy = y) =>
  `${yy}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const periods = (base: number) => [
  {
    from: d(12, 2),
    to: d(12, 26),
    room: "",
    meal: "Soft All Inclusive",
    currency: "EGP",
    sgl: base * 0.75,
    dbl: base,
    tpl: base * 1.5,
    quad: null,
    weekend: null,
    holiday: null,
    child_policy: "",
    extra_charges: "",
    notes: "",
  },
  {
    from: d(12, 27),
    to: d(1, 4, y + 1),
    room: "",
    meal: "Soft All Inclusive",
    currency: "EGP",
    sgl: base * 0.88,
    dbl: base * 1.17,
    tpl: base * 1.76,
    quad: null,
    weekend: null,
    holiday: null,
    child_policy: "الطفل من 6 لـ 12 سنة 50%، أقل من 6 سنوات مجانًا (بحد أقصى طفلين)",
    extra_charges: "",
    notes: "عائلات فقط",
  },
  {
    from: d(1, 5, y + 1),
    to: d(4, 30, y + 1),
    room: "",
    meal: "Soft All Inclusive",
    currency: "EGP",
    sgl: base * 0.75,
    dbl: base,
    tpl: base * 1.5,
    quad: null,
    weekend: null,
    holiday: null,
    child_policy: "",
    extra_charges: "",
    notes: "",
  },
];

export const MOCK_CATALOG: SiteCatalog = {
  today: new Date().toISOString().slice(0, 10),
  contact: { whatsapp: "201001234567", phone: "+20 100 123 4567", email: "b2b@locationtravel.com" },
  hotels: [
    {
      slug: "h-0001",
      name: "Rehana Royal Resort",
      destination: "شرم الشيخ",
      stars: 5,
      amenities: ["family_rooms", "aqua_park", "beach", "pool"],
      meal_plan: "Soft All Inclusive",
      card: img("day_beach.jpg"),
      hero: img("day_beach.jpg"),
      beach: img("sinai.jpg"),
      gallery: [img("day_beach.jpg"), img("hurghada.jpg"), img("sahel.jpg"), img("lobby.jpg")],
      description:
        "منتجع خمس نجوم على شاطئ خاص في خليج نبق، حمامات سباحة وأكوا بارك ومناسب للعائلات.",
      child_policy: "الطفل الأول أقل من 6 سنوات مجانًا. من 6 لـ 12 سنة 50% من سعر الفرد.",
      extra_charges: "عشاء جالا ليلة رأس السنة إجباري.",
      notes: "الأسعار للغرفة في الليلة شاملة الضرائب والخدمة.",
      check_in: "14:00",
      check_out: "12:00",
      periods: periods(9800),
    },
    {
      slug: "h-0002",
      name: "Rehana Resort",
      destination: "شرم الشيخ",
      stars: 4,
      amenities: ["family_rooms", "pool", "beach"],
      meal_plan: "Soft All Inclusive",
      card: img("hurghada.jpg"),
      hero: img("hurghada.jpg"),
      gallery: [img("hurghada.jpg"), img("day_beach.jpg")],
      description: "",
      periods: periods(6200),
    },
    {
      slug: "h-0003",
      name: "Turquois Resort",
      destination: "الغردقة",
      stars: 4,
      amenities: ["pool", "beach"],
      meal_plan: "Half Board",
      card: img("sahel.jpg"),
      hero: img("sahel.jpg"),
      gallery: [img("sahel.jpg")],
      periods: periods(3900).map((p) => ({ ...p, meal: "Half Board" })),
    },
  ],
};
