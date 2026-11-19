// «صفحة الفندق على موقع الشركات» (owner 2026-11-19: the B2B site shows hotels like a booking site; what
// it needs that the hotel didn't have gets a place here). Pure form ⇄ payload helpers; the server cleans
// it again (ops_private.hotel_web_extra_clean) and keeps it in accommodations.web_extra.

export const PROPERTY_TYPES: [string, string][] = [
  ["hotel", "فندق"],
  ["resort", "منتجع"],
  ["aparthotel", "أبارت أوتيل"],
  ["apartment", "شقة فندقية"],
  ["villa", "فيلا"],
  ["camp", "كامب"],
  ["boat", "مركب نيلي"],
  ["guesthouse", "بيت ضيافة"],
];
export const NEARBY_KINDS: [string, string][] = [
  ["nearby", "جنبه"],
  ["food", "مطاعم وكافيهات"],
  ["beach", "شواطئ"],
  ["attraction", "أماكن سياحية"],
  ["transport", "مواصلات"],
  ["airport", "مطارات"],
];
export const CARDS: [string, string][] = [
  ["visa", "فيزا"],
  ["mastercard", "ماستركارد"],
  ["meeza", "ميزة"],
  ["amex", "أمريكان إكسبريس"],
  ["cash", "كاش"],
  ["transfer", "تحويل بنكي"],
  ["instapay", "إنستاباي"],
];
export const PETS: [string, string][] = [
  ["", "مش محدد"],
  ["not_allowed", "ممنوع"],
  ["allowed", "مسموح"],
  ["on_request", "بالطلب"],
];

export type RoomExtraForm = {
  size_m2: string;
  beds: string;
  view: string;
  nonsmoking: boolean;
  description: string;
  facilities: string;
};
export type WebExtraForm = {
  property_type: string;
  location_note: string;
  beach_note: string;
  center_distance: string;
  languages: string;
  popular: string[];
  stay_highlights: { title: string; text: string }[];
  nearby: { kind: string; name: string; distance: string }[];
  rules: {
    cancellation: string;
    prepayment: string;
    children: string;
    age_restriction: string;
    pets: string;
    pets_note: string;
    groups: string;
    smoking: string;
    parties: string;
    quiet_hours: string;
    cards: string[];
  };
  fine_print: string;
  faq: { q: string; a: string }[];
  rooms: Record<string, RoomExtraForm>;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export const emptyRoom = (): RoomExtraForm => ({
  size_m2: "",
  beds: "",
  view: "",
  nonsmoking: false,
  description: "",
  facilities: "",
});

export function toWebExtraForm(raw: Record<string, unknown>): WebExtraForm {
  const r = obj(raw["rules"]);
  const rooms: Record<string, RoomExtraForm> = {};
  for (const [id, v] of Object.entries(obj(raw["rooms"]))) {
    const o = obj(v);
    rooms[id] = {
      size_m2: o["size_m2"] === undefined || o["size_m2"] === null ? "" : String(o["size_m2"]),
      beds: str(o["beds"]),
      view: str(o["view"]),
      nonsmoking: o["smoking"] === false,
      description: str(o["description"]),
      facilities: arr<string>(o["facilities"]).join("، "),
    };
  }
  return {
    property_type: str(raw["property_type"]),
    location_note: str(raw["location_note"]),
    beach_note: str(raw["beach_note"]),
    center_distance: str(raw["center_distance"]),
    languages: arr<string>(raw["languages"]).join("، "),
    popular: arr<string>(raw["popular"]),
    stay_highlights: arr<{ title: string; text: string }>(raw["stay_highlights"]).map((h) => ({
      title: str(h.title),
      text: str(h.text),
    })),
    nearby: arr<{ kind: string; name: string; distance: string }>(raw["nearby"]).map((n) => ({
      kind: str(n.kind) || "nearby",
      name: str(n.name),
      distance: str(n.distance),
    })),
    rules: {
      cancellation: str(r["cancellation"]),
      prepayment: str(r["prepayment"]),
      children: str(r["children"]),
      age_restriction: str(r["age_restriction"]),
      pets: str(r["pets"]),
      pets_note: str(r["pets_note"]),
      groups: str(r["groups"]),
      smoking: str(r["smoking"]),
      parties: str(r["parties"]),
      quiet_hours: str(r["quiet_hours"]),
      cards: arr<string>(r["cards"]),
    },
    fine_print: str(raw["fine_print"]),
    faq: arr<{ q: string; a: string }>(raw["faq"]).map((f) => ({ q: str(f.q), a: str(f.a) })),
    rooms,
  };
}

const split = (s: string) =>
  s
    .split(/[،,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** What is sent as web_extra (empty parts left out; the server cleans it again). */
export function webExtraPayload(f: WebExtraForm): Record<string, unknown> {
  const t = (s: string) => s.trim();
  const out: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => {
    if (v === "" || v === undefined || (Array.isArray(v) && !v.length)) return;
    if (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length) return;
    out[k] = v;
  };
  put("property_type", f.property_type);
  put("location_note", t(f.location_note));
  put("beach_note", t(f.beach_note));
  put("center_distance", t(f.center_distance));
  put("languages", split(f.languages));
  put("popular", f.popular.slice(0, 8));
  put(
    "stay_highlights",
    f.stay_highlights.filter((h) => t(h.title)).map((h) => ({ title: t(h.title), text: t(h.text) })),
  );
  put(
    "nearby",
    f.nearby.filter((n) => t(n.name)).map((n) => ({ kind: n.kind, name: t(n.name), distance: t(n.distance) })),
  );
  const rules: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f.rules)) {
    if (k === "cards") {
      if ((v as string[]).length) rules[k] = v;
    } else if (t(v as string)) rules[k] = t(v as string);
  }
  put("rules", rules);
  put("fine_print", t(f.fine_print));
  put("faq", f.faq.filter((x) => t(x.q)).map((x) => ({ q: t(x.q), a: t(x.a) })));
  const rooms: Record<string, unknown> = {};
  for (const [id, r] of Object.entries(f.rooms)) {
    const o: Record<string, unknown> = {};
    if (/^\d{1,4}$/.test(t(r.size_m2))) o["size_m2"] = Number(t(r.size_m2));
    if (t(r.beds)) o["beds"] = t(r.beds);
    if (t(r.view)) o["view"] = t(r.view);
    if (r.nonsmoking) o["smoking"] = false;
    if (t(r.description)) o["description"] = t(r.description);
    const fac = split(r.facilities);
    if (fac.length) o["facilities"] = fac;
    if (Object.keys(o).length) rooms[id] = o;
  }
  put("rooms", rooms);
  return out;
}

/** How complete the website page is (a checklist for contracting). */
export function webExtraDone(f: WebExtraForm) {
  const items = [
    { label: "نوع المكان", done: !!f.property_type },
    { label: "سطر الموقع", done: !!f.location_note.trim() },
    { label: "مميزات المكان", done: f.stay_highlights.some((h) => h.title.trim()) },
    { label: "تفاصيل الغرف", done: Object.values(f.rooms).some((r) => r.beds.trim() || r.size_m2.trim()) },
    { label: "سياسة الإلغاء", done: !!f.rules.cancellation.trim() },
    { label: "المنطقة حوالين الفندق", done: f.nearby.some((n) => n.name.trim()) },
  ];
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}
