// Day trips («رحلات اليوم») — a ready program with its price and what it includes, like the Umrah
// programs: one or more options (e.g. «بدون نقل» / «شامل النقل») priced per adult / child / infant,
// or one price for the whole booking (private boat or car). Pure helpers; the server prices it again
// in ops_private.trip_price.

export type TripPer = "person" | "booking";
export type TripPrices = { adult?: number; child?: number; infant?: number; group?: number };
export type TripOption = { name: string; per: TripPer; transport: boolean; prices: TripPrices };
export type TripPickup = { name: string; time: string };
export type Trip = {
  category: string;
  destination: string;
  start_time: string;
  end_time: string;
  meeting_point: string;
  /** ISO week days it runs (1 = Mon … 7 = Sun); empty = every day */
  days: number[];
  /** seats per day; null = open */
  capacity: number | null;
  child_age: string;
  includes: string[];
  excludes: string[];
  notes: string;
  pickups: TripPickup[];
  options: TripOption[];
};
export type TripCost = { options: TripPrices[] };

/** What the agent picked. */
export type TripPick = {
  option: number;
  adults: number;
  children: number;
  infants: number;
  pickup: string;
};

export const TRIP_CATEGORIES = [
  "رحلات جماعية",
  "رحلات خاصة",
  "رحلات يخت",
  "داي يوز شاطئ / فندق",
  "سفاري ومغامرة",
  "رحلات بحرية",
  "غطس وسنوركل",
  "جولات في المدينة",
  "أنشطة",
];
export const TRIP_INCLUDES = [
  "نقل من الفندق",
  "غدا",
  "مشروبات",
  "مرشد",
  "تذاكر الدخول",
  "سنوركل",
  "جاكيت نجاة",
  "تأمين",
];
/** ISO week days, Saturday first (the Egyptian week). */
export const WEEK: { iso: number; label: string }[] = [
  { iso: 6, label: "السبت" },
  { iso: 7, label: "الحد" },
  { iso: 1, label: "الاتنين" },
  { iso: 2, label: "التلات" },
  { iso: 3, label: "الأربع" },
  { iso: 4, label: "الخميس" },
  { iso: 5, label: "الجمعة" },
];

export const emptyTripPick = (option = 0): TripPick => ({
  option,
  adults: 0,
  children: 0,
  infants: 0,
  pickup: "",
});

export const tripPersons = (p: TripPick) => p.adults + p.children + p.infants;

const round2 = (n: number) => Math.round(n * 100) / 100;

function total(opt: TripOption | undefined, prices: TripPrices | undefined, p: TripPick) {
  if (!opt || !prices) return null;
  if (tripPersons(p) === 0) return null;
  if (opt.per === "booking") return prices.group ?? null;
  let t = 0;
  for (const [n, k] of [
    [p.adults, "adult"],
    [p.children, "child"],
    [p.infants, "infant"],
  ] as const) {
    if (n === 0) continue;
    const v = prices[k];
    if (v === undefined) return null;
    t += n * v;
  }
  return round2(t);
}

/** Selling total (null when a picked person type has no price, or nobody is picked). */
export const tripTotal = (t: Trip, p: TripPick) => {
  const o = t.options[p.option];
  return total(o, o?.prices, p);
};

/** Cost total (null when a needed cost is missing). */
export const tripCost = (t: Trip, c: TripCost, p: TripPick) =>
  total(t.options[p.option], c.options[p.option], p);

/** «2 كبار + 1 طفل + 1 رضيع» (the server writes the same). */
export const tripPickText = (p: TripPick) =>
  [
    p.adults > 0 ? `${p.adults} كبار` : "",
    p.children > 0 ? `${p.children} طفل` : "",
    p.infants > 0 ? `${p.infants} رضيع` : "",
  ]
    .filter(Boolean)
    .join(" + ");

/** The card's «from» price: the cheapest adult (or whole booking) price. */
export function tripFrom(t: Trip): { v: number; per: TripPer } | null {
  let best: { v: number; per: TripPer } | null = null;
  for (const o of t.options) {
    const v = o.per === "booking" ? o.prices.group : o.prices.adult;
    if (v !== undefined && (best === null || v < best.v)) best = { v, per: o.per };
  }
  return best;
}

/** Does the trip run on this ISO date? */
export function runsOn(t: Trip, iso: string) {
  if (!iso || t.days.length === 0) return true;
  const d = new Date(`${iso}T00:00:00`);
  const dow = ((d.getDay() + 6) % 7) + 1;
  return t.days.includes(dow);
}

export const daysText = (days: readonly number[]) =>
  days.length === 0 || days.length === 7
    ? "كل يوم"
    : WEEK.filter((w) => days.includes(w.iso))
        .map((w) => w.label)
        .join("، ");

const n = (v: unknown) =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : null;
const strs = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((x) => x.trim()) : []);

function readPrices(v: unknown): TripPrices {
  const o = (v ?? {}) as Record<string, unknown>;
  const out: TripPrices = {};
  for (const k of ["adult", "child", "infant", "group"] as const) {
    const x = n(o[k]);
    if (x !== null && Number.isFinite(x) && x >= 0) out[k] = x;
  }
  return out;
}

/** Reads a trip program from the server (null when it has no options). */
export function readTrip(v: unknown): Trip | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const options = Array.isArray(o["options"]) ? (o["options"] as Record<string, unknown>[]) : [];
  if (options.length === 0) return null;
  const cap = n(o["capacity"]);
  return {
    category: String(o["category"] ?? ""),
    destination: String(o["destination"] ?? ""),
    start_time: String(o["start_time"] ?? ""),
    end_time: String(o["end_time"] ?? ""),
    meeting_point: String(o["meeting_point"] ?? ""),
    days: Array.isArray(o["days"])
      ? (o["days"] as unknown[]).map(Number).filter((d) => d >= 1 && d <= 7)
      : [],
    capacity: cap !== null && cap > 0 ? cap : null,
    child_age: String(o["child_age"] ?? ""),
    includes: strs(o["includes"]),
    excludes: strs(o["excludes"]),
    notes: String(o["notes"] ?? ""),
    pickups: Array.isArray(o["pickups"])
      ? (o["pickups"] as Record<string, unknown>[])
          .map((p) => ({ name: String(p["name"] ?? ""), time: String(p["time"] ?? "") }))
          .filter((p) => p.name.trim())
      : [],
    options: options.map((x) => ({
      name: String(x["name"] ?? ""),
      per: x["per"] === "booking" ? "booking" : "person",
      transport: x["transport"] === true,
      prices: readPrices(x["prices"]),
    })),
  };
}

export const readTripCost = (v: unknown): TripCost | null => {
  if (!v || typeof v !== "object") return null;
  const o = (v as Record<string, unknown>)["options"];
  return Array.isArray(o) ? { options: o.map(readPrices) } : null;
};

// ------------------------------------------------------------------ the editor's form
type Money = { adult: string; child: string; infant: string; group: string };
export type TripForm = {
  category: string;
  destination: string;
  start_time: string;
  end_time: string;
  meeting_point: string;
  days: number[];
  capacity: string;
  child_age: string;
  includes: string[];
  excludes: string;
  notes: string;
  pickups: { key: number; name: string; time: string }[];
  options: {
    key: number;
    name: string;
    per: TripPer;
    transport: boolean;
    price: Money;
    cost: Money;
  }[];
};

let seq = 1;
const blank = (): Money => ({ adult: "", child: "", infant: "", group: "" });
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const money = (p: TripPrices | undefined): Money => ({
  adult: s(p?.adult),
  child: s(p?.child),
  infant: s(p?.infant),
  group: s(p?.group),
});

export const newTripOption = (name = ""): TripForm["options"][number] => ({
  key: seq++,
  name,
  per: "person",
  transport: false,
  price: blank(),
  cost: blank(),
});
export const newPickup = (): TripForm["pickups"][number] => ({ key: seq++, name: "", time: "" });

export function tripForm(t: Trip | null, c: TripCost | null): TripForm {
  if (!t)
    return {
      category: "",
      destination: "",
      start_time: "",
      end_time: "",
      meeting_point: "",
      days: [],
      capacity: "",
      child_age: "",
      includes: [],
      excludes: "",
      notes: "",
      pickups: [],
      options: [newTripOption("بدون نقل")],
    };
  return {
    category: t.category,
    destination: t.destination,
    start_time: t.start_time,
    end_time: t.end_time,
    meeting_point: t.meeting_point,
    days: t.days,
    capacity: s(t.capacity),
    child_age: t.child_age,
    includes: t.includes,
    excludes: t.excludes.join("\n"),
    notes: t.notes,
    pickups: t.pickups.map((p) => ({ key: seq++, ...p })),
    options: t.options.map((o, i) => ({
      key: seq++,
      name: o.name,
      per: o.per,
      transport: o.transport,
      price: money(o.prices),
      cost: money(c?.options[i]),
    })),
  };
}

const typed = (v: string) => {
  const t = v.trim().replace(/,/g, "");
  if (t === "") return undefined;
  const x = Number(t);
  return Number.isFinite(x) && x >= 0 ? x : undefined;
};

function pricesOf(m: Money, per: TripPer, keepZero: boolean): TripPrices {
  const out: TripPrices = {};
  const keys = per === "booking" ? (["group"] as const) : (["adult", "child", "infant"] as const);
  for (const k of keys) {
    const v = typed(m[k]);
    if (v === undefined) continue;
    if (v > 0 || keepZero || k === "infant") out[k] = v;
  }
  return out;
}

/** Form → trip and costs without failing (every option kept so the picked index stays). */
export function formTrip(f: TripForm): { trip: Trip; cost: TripCost } {
  const cap = typed(f.capacity);
  const trip: Trip = {
    category: f.category.trim(),
    destination: f.destination.trim(),
    start_time: f.start_time.trim(),
    end_time: f.end_time.trim(),
    meeting_point: f.meeting_point.trim(),
    days: [...f.days].sort((a, b) => a - b),
    capacity: cap !== undefined && cap > 0 ? Math.trunc(cap) : null,
    child_age: f.child_age.trim(),
    includes: f.includes,
    excludes: f.excludes
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    notes: f.notes.trim(),
    pickups: f.pickups
      .filter((p) => p.name.trim())
      .map((p) => ({ name: p.name.trim(), time: p.time.trim() })),
    options: f.options.map((o) => ({
      name: o.name.trim(),
      per: o.per,
      transport: o.transport,
      prices: pricesOf(o.price, o.per, false),
    })),
  };
  return { trip, cost: { options: f.options.map((o) => pricesOf(o.cost, o.per, true)) } };
}

/** First thing missing before saving / booking (null = fine). */
export function tripFormProblem(f: TripForm): string | null {
  if (f.options.length === 0) return "أضف اختيار واحد على الأقل";
  for (const [i, o] of f.options.entries()) {
    const w = o.name.trim() || `الاختيار ${i + 1}`;
    if (o.per === "booking" ? !(typed(o.price.group)! > 0) : !(typed(o.price.adult)! > 0))
      return `${w}: اكتب ${o.per === "booking" ? "سعر الحجز كله" : "سعر الفرد الكبير"}`;
  }
  return null;
}

/** Payload for public.service_offer_save. */
export function tripPayload(f: TripForm) {
  const { trip, cost } = formTrip(f);
  return { program: trip, program_cost: cost };
}

/** «09:00 ← 16:00» */
export const timesText = (t: Pick<Trip, "start_time" | "end_time">) =>
  [t.start_time, t.end_time].filter(Boolean).join(" ← ");
