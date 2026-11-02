// Umrah / Hajj programs (shaped like the companies' flyers) — pure helpers.
export type RoomKind = "double" | "triple" | "quad";
export const ROOM_KINDS: RoomKind[] = ["double", "triple", "quad"];
export const ROOM_LABEL: Record<RoomKind, string> = {
  double: "ثنائي",
  triple: "ثلاثي",
  quad: "رباعي",
};

export type ProgramStay = { city: string; nights: number; hotel: string; note: string };
export type ProgramOption = {
  name: string;
  stays: ProgramStay[];
  prices: Partial<Record<RoomKind, number>>;
};
export type Program = {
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
            }))
          : [],
        prices,
      };
    }),
  };
}
