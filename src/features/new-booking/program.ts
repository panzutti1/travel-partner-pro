// Umrah / Hajj programs (shaped like the companies' flyers) — pure helpers.
export type RoomKind = "double" | "triple" | "quad";
export const ROOM_KINDS: RoomKind[] = ["double", "triple", "quad"];
export const ROOM_LABEL: Record<RoomKind, string> = {
  double: "ثنائي",
  triple: "ثلاثي",
  quad: "رباعي",
};

export type ProgramStay = { city: string; nights: number; hotel: string; note: string } & StayExtra;
export type ProgramOption = {
  name: string;
  stays: ProgramStay[];
  prices: Partial<Record<RoomKind, number>>;
};
/** What the B2B website shows about a program (owner 2026-11-17); all optional. */
export type ProgramWeb = {
  description?: string;
  photos?: string[];
  visa?: string;
  supervisor?: string;
  baggage?: string;
  cancellation?: string;
  book_by?: string;
  excludes?: string[];
  departures?: { date: string; seats: number | null; full: boolean }[];
  itinerary?: { day: string; title: string; text: string }[];
  flights?: {
    leg: "go" | "back";
    from: string;
    to: string;
    date: string;
    time: string;
    flight_no: string;
  }[];
  /** other offers only (service_offers.web): what's included, what to bring, vehicle, duration */
  includes?: string[];
  bring?: string;
  vehicle?: string;
  duration?: string;
  /** day-trip page facts (owner 2026-11-19): type, place, map, video, card label, minimum age, what the trip has, questions */
  tour_type?: string;
  location?: string;
  map_url?: string;
  video_url?: string;
  badge?: string;
  min_age?: number;
  features?: string[];
  faq?: { q: string; a: string }[];
};
/** Extra facts about a hotel stay for the website. */
export type StayExtra = { stars?: number; distance?: string; meals?: string; photo?: string };

export type Program = {
  web?: ProgramWeb;
  days: number;
  nights: number;
  route: string;
  airline: string;
  includes: string[];
  papers: string[];
  notes: string;
  child_age: string;
  child_price: number | null;
  infant_price: number | null;
  options: ProgramOption[];
};
export type ProgramCost = {
  options: Partial<Record<RoomKind, number>>[];
  child?: number;
  infant?: number;
};

/** What the agent picked: hotel option and people per room type. */
export type ProgramPick = {
  option: number;
  rooms: Record<RoomKind, number>;
  children: number;
  infants: number;
};

export const INCLUDES = [
  "تذكرة طيران",
  "إقامة فندقية",
  "نقل",
  "مزارات",
  "إشراف",
  "تأشيرة + باركود",
  "وجبات",
  "هدايا",
];

export const emptyPick = (option = 0): ProgramPick => ({
  option,
  rooms: { double: 0, triple: 0, quad: 0 },
  children: 0,
  infants: 0,
});

export const pickPersons = (p: ProgramPick) =>
  p.rooms.double + p.rooms.triple + p.rooms.quad + p.children + p.infants;

/** Selling total of a pick (null when a picked room has no price in that option). */
export function pickTotal(prog: Program, p: ProgramPick): number | null {
  const opt = prog.options[p.option];
  if (!opt) return null;
  let t = 0;
  for (const k of ROOM_KINDS) {
    if (p.rooms[k] === 0) continue;
    const price = opt.prices[k];
    if (price === undefined) return null;
    t += p.rooms[k] * price;
  }
  if (p.children > 0) {
    if (prog.child_price === null) return null;
    t += p.children * prog.child_price;
  }
  if (p.infants > 0) {
    if (prog.infant_price === null) return null;
    t += p.infants * prog.infant_price;
  }
  return Math.round(t * 100) / 100;
}

export const pickText = (p: ProgramPick) =>
  [
    ...ROOM_KINDS.filter((k) => p.rooms[k] > 0).map((k) => `${p.rooms[k]} ${ROOM_LABEL[k]}`),
    p.children > 0 ? `${p.children} طفل` : "",
    p.infants > 0 ? `${p.infants} رضيع` : "",
  ]
    .filter(Boolean)
    .join(" + ");

/** Lowest price of any room in any option (the card's «from»). */
export function fromPrice(prog: Program): number | null {
  const all = prog.options.flatMap((o) =>
    ROOM_KINDS.map((k) => o.prices[k]).filter((x): x is number => x !== undefined),
  );
  return all.length ? Math.min(...all) : null;
}

const n = (v: unknown) =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : null;

/** Reads the program jsonb from the server. */
export function readProgram(v: unknown): Program | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const options = Array.isArray(o["options"]) ? (o["options"] as Record<string, unknown>[]) : [];
  if (options.length === 0) return null;
  return {
    days: n(o["days"]) ?? 0,
    nights: n(o["nights"]) ?? 0,
    route: String(o["route"] ?? ""),
    airline: String(o["airline"] ?? ""),
    includes: Array.isArray(o["includes"]) ? (o["includes"] as string[]) : [],
    papers: Array.isArray(o["papers"]) ? (o["papers"] as string[]) : [],
    notes: String(o["notes"] ?? ""),
    child_age: String(o["child_age"] ?? ""),
    child_price: n(o["child_price"]),
    infant_price: n(o["infant_price"]),
    options: options.map((x) => {
      const prices: Partial<Record<RoomKind, number>> = {};
      const pr = (x["prices"] ?? {}) as Record<string, unknown>;
      for (const k of ROOM_KINDS) {
        const v2 = n(pr[k]);
        if (v2 !== null && v2 > 0) prices[k] = v2;
      }
      return {
        name: String(x["name"] ?? ""),
        stays: Array.isArray(x["stays"])
          ? (x["stays"] as Record<string, unknown>[]).map((s) => ({
              city: String(s["city"] ?? ""),
              nights: n(s["nights"]) ?? 0,
              hotel: String(s["hotel"] ?? ""),
              note: String(s["note"] ?? ""),
              ...stayExtra(s),
            }))
          : [],
        prices,
      };
    }),
    ...(o["web"] && typeof o["web"] === "object" ? { web: o["web"] as ProgramWeb } : {}),
  };
}

function stayExtra(s: Record<string, unknown>): StayExtra {
  const e: StayExtra = {};
  if (typeof s["stars"] === "number") e.stars = s["stars"];
  if (typeof s["distance"] === "string" && s["distance"]) e.distance = s["distance"];
  if (typeof s["meals"] === "string" && s["meals"]) e.meals = s["meals"];
  if (typeof s["photo"] === "string" && s["photo"]) e.photo = s["photo"];
  return e;
}

/** «بيانات الموقع» while editing (strings). */
export type WebForm = {
  description: string;
  photos: string[];
  visa: string;
  supervisor: string;
  baggage: string;
  cancellation: string;
  book_by: string;
  excludes: string;
  departures: { date: string; seats: string; full: boolean }[];
  itinerary: { day: string; title: string; text: string }[];
  flights: {
    leg: "go" | "back";
    from: string;
    to: string;
    date: string;
    time: string;
    flight_no: string;
  }[];
  includes: string;
  bring: string;
  vehicle: string;
  duration: string;
  tour_type: string;
  location: string;
  map_url: string;
  video_url: string;
  badge: string;
  min_age: string;
  features: string;
  faq: { q: string; a: string }[];
};

export const emptyWeb = (): WebForm => ({
  description: "",
  photos: [],
  visa: "",
  supervisor: "",
  baggage: "",
  cancellation: "",
  book_by: "",
  excludes: "",
  departures: [],
  itinerary: [],
  flights: [],
  includes: "",
  bring: "",
  vehicle: "",
  duration: "",
  tour_type: "",
  location: "",
  map_url: "",
  video_url: "",
  badge: "",
  min_age: "",
  features: "",
  faq: [],
});

export function webForm(w: ProgramWeb | undefined): WebForm {
  if (!w) return emptyWeb();
  return {
    description: w.description ?? "",
    photos: w.photos ?? [],
    visa: w.visa ?? "",
    supervisor: w.supervisor ?? "",
    baggage: w.baggage ?? "",
    cancellation: w.cancellation ?? "",
    book_by: w.book_by ?? "",
    excludes: (w.excludes ?? []).join("\n"),
    departures: (w.departures ?? []).map((d) => ({
      date: d.date,
      seats: d.seats === null || d.seats === undefined ? "" : String(d.seats),
      full: !!d.full,
    })),
    itinerary: w.itinerary ?? [],
    flights: w.flights ?? [],
    includes: (w.includes ?? []).join("\n"),
    bring: w.bring ?? "",
    vehicle: w.vehicle ?? "",
    duration: w.duration ?? "",
    tour_type: w.tour_type ?? "",
    location: w.location ?? "",
    map_url: w.map_url ?? "",
    video_url: w.video_url ?? "",
    badge: w.badge ?? "",
    min_age: w.min_age === undefined ? "" : String(w.min_age),
    features: (w.features ?? []).join("\n"),
    faq: w.faq ?? [],
  };
}

/** Form → program.web; empty parts are dropped (the server cleans again). */
export function webPayload(f: WebForm): ProgramWeb | undefined {
  const t = (v: string) => v.trim();
  const w: ProgramWeb = {};
  if (t(f.description)) w.description = t(f.description);
  if (f.photos.length) w.photos = f.photos;
  if (t(f.visa)) w.visa = t(f.visa);
  if (t(f.supervisor)) w.supervisor = t(f.supervisor);
  if (t(f.baggage)) w.baggage = t(f.baggage);
  if (t(f.cancellation)) w.cancellation = t(f.cancellation);
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.book_by)) w.book_by = f.book_by;
  const ex = f.excludes.split("\n").map(t).filter(Boolean);
  if (ex.length) w.excludes = ex;
  const deps = f.departures
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .map((d) => ({
      date: d.date,
      seats: d.seats.trim() === "" ? null : Math.max(0, Math.round(Number(d.seats)) || 0),
      full: d.full,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (deps.length) w.departures = deps;
  const days = f.itinerary
    .filter((d) => t(d.title) || t(d.text))
    .map((d) => ({ day: t(d.day), title: t(d.title), text: t(d.text) }));
  if (days.length) w.itinerary = days;
  const fl = f.flights
    .filter((x) => t(x.from) || t(x.to))
    .map((x) => ({ ...x, from: t(x.from), to: t(x.to), flight_no: t(x.flight_no) }));
  if (fl.length) w.flights = fl;
  const inc = f.includes.split("\n").map(t).filter(Boolean);
  if (inc.length) w.includes = inc;
  if (t(f.bring)) w.bring = t(f.bring);
  if (t(f.vehicle)) w.vehicle = t(f.vehicle);
  if (t(f.duration)) w.duration = t(f.duration);
  if (t(f.tour_type)) w.tour_type = t(f.tour_type);
  if (t(f.location)) w.location = t(f.location);
  if (/^https:\/\//i.test(t(f.map_url))) w.map_url = t(f.map_url);
  if (/^https:\/\//i.test(t(f.video_url))) w.video_url = t(f.video_url);
  if (t(f.badge)) w.badge = t(f.badge);
  if (/^\d{1,2}$/.test(t(f.min_age))) w.min_age = Number(t(f.min_age));
  const feats = f.features.split("\n").map(t).filter(Boolean);
  if (feats.length) w.features = feats;
  const faq = f.faq.filter((x) => t(x.q)).map((x) => ({ q: t(x.q), a: t(x.a) }));
  if (faq.length) w.faq = faq;
  return Object.keys(w).length ? w : undefined;
}

/** The program as typed in `ProgramEditor` (strings while editing). */
export type ProgramForm = {
  /** «بيانات الموقع» (only our own programs; another company's leaves it empty) */
  web?: WebForm;
  days: string;
  nights: string;
  route: string;
  airline: string;
  includes: string[];
  papers: string;
  notes: string;
  child_age: string;
  child_price: string;
  child_cost: string;
  infant_price: string;
  infant_cost: string;
  options: {
    key: number;
    name: string;
    stays: { city: string; nights: string; hotel: string; note: string; extra?: StayExtra }[];
    price: Record<RoomKind, string>;
    cost: Record<RoomKind, string>;
  }[];
};

const typed = (v: string) => {
  const t = v.trim().replace(/,/g, "");
  if (t === "") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

/** Form → program and costs without failing (another company's program, typed while on the
    phone): every option is kept so the picked option's index stays the same. */
export function formProgram(f: ProgramForm): { program: Program; cost: ProgramCost } {
  const program: Program = {
    days: Number(f.days) || 0,
    nights: Number(f.nights) || 0,
    route: f.route.trim(),
    airline: f.airline.trim(),
    includes: f.includes,
    papers: f.papers
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    notes: f.notes.trim(),
    child_age: f.child_age.trim(),
    child_price: typed(f.child_price),
    infant_price: typed(f.infant_price),
    options: f.options.map((o) => {
      const prices: Partial<Record<RoomKind, number>> = {};
      for (const k of ROOM_KINDS) {
        const v = typed(o.price[k]);
        if (v !== null && v > 0) prices[k] = v;
      }
      return {
        name: o.name.trim(),
        stays: o.stays
          .filter((x) => x.city.trim() || x.hotel.trim())
          .map((x) => ({
            city: x.city.trim(),
            nights: Number(x.nights) || 0,
            hotel: x.hotel.trim(),
            note: x.note.trim(),
          })),
        prices,
      };
    }),
  };
  const cost: ProgramCost = {
    options: f.options.map((o) => {
      const out: Partial<Record<RoomKind, number>> = {};
      for (const k of ROOM_KINDS) {
        const v = typed(o.cost[k]);
        if (v !== null && v >= 0) out[k] = v;
      }
      return out;
    }),
  };
  const ch = typed(f.child_cost);
  const inf = typed(f.infant_cost);
  if (ch !== null) cost.child = ch;
  if (inf !== null) cost.infant = inf;
  return { program, cost };
}

/** Cost total of a pick (null when a picked room/child has no cost typed). */
export function pickCost(c: ProgramCost, p: ProgramPick): number | null {
  const opt = c.options[p.option];
  if (!opt) return null;
  let t = 0;
  for (const k of ROOM_KINDS) {
    if (p.rooms[k] === 0) continue;
    const v = opt[k];
    if (v === undefined) return null;
    t += p.rooms[k] * v;
  }
  if (p.children > 0) {
    if (c.child === undefined) return null;
    t += p.children * c.child;
  }
  if (p.infants > 0) {
    if (c.infant === undefined) return null;
    t += p.infants * c.infant;
  }
  return Math.round(t * 100) / 100;
}

/** «مكة المكرمة 11 ليلة — منازل العين | المدينة المنورة 3 ليالي — وادي السفراء» */
export const staysText = (o: ProgramOption | undefined) =>
  (o?.stays ?? [])
    .map((s) =>
      [s.city, s.nights > 0 ? `${s.nights} ليالي` : "", s.hotel ? `— ${s.hotel}` : ""]
        .filter(Boolean)
        .join(" "),
    )
    .join(" | ");
