// «نموذج طلب الفندق» (owner 2026-11-30): a message the agent sends the customer (WhatsApp), the customer fills it
// (hotel, arrival / departure, one line per room: type | guests | children | ages | other dates), and the agent pastes
// the reply back — this file builds the message, reads the reply, finds the hotel and the room types, and lays the
// rooms on the hotel card (one period per pair of dates). Pure; the dialog is `HotelRequestDialog.tsx`.
import { freeDate, guessType } from "@/features/hotel-bookings/rooming-free";
import { fold } from "./hotel-search";
import {
  autoAssign,
  newPax,
  nextKey,
  slotId,
  type ExtRoom,
  type ExternalHotelLine,
  type HotelLine,
  type Pax,
  type RoomInfo,
  type RoomPick,
} from "./model";

// ------------------------------------------------------------------ the message
/** the template the owner approved (2026-11-30); the hotel's room types are listed when it is picked */
export function requestMessage(o: { hotel?: string; types?: readonly string[] } = {}): string {
  const hotel = (o.hotel ?? "").trim();
  const types = (o.types ?? []).filter((t) => t.trim());
  return [
    "📌 اسم الفندق:",
    hotel ? `   ${hotel}` : "   مثال: ريكسوس شرم الشيخ",
    "",
    "📅 تاريخ الوصول (يوم/شهر/سنة):",
    "   ",
    "📅 تاريخ الخروج (يوم/شهر/سنة):",
    "   ",
    "",
    "🛏️ الغرف — كل غرفة في سطر:",
    "نوع الغرفة | أسماء النزلاء | عدد الأطفال | سن الأطفال",
    ...(types.length ? [`   الأنواع المتاحة: ${types.join("، ")}`] : []),
    "   مثال: تريبل | أحمد سامي | 3 | 4، 7، 10",
    "",
    "غرفة تواريخها مختلفة؟ اكتب تاريخها في آخر السطر:",
    "   مثال: دبل | كريم حسن | 0 | | من 06/12 لـ 08/12",
  ].join("\n");
}

// ------------------------------------------------------------------ reading the reply
export type ReqRoom = {
  /** line number in the pasted text (1-based), for the preview */
  line: number;
  /** the room type as written */
  type: string;
  names: string[];
  /** children as written (null = not written) */
  kids: number | null;
  ages: number[];
  /** the room's own dates ("" = the request's) */
  checkIn: string;
  checkOut: string;
  issues: string[];
};
export type HotelRequest = {
  hotel: string;
  checkIn: string;
  checkOut: string;
  rooms: ReqRoom[];
  /** a date was written without a year: the nearest coming one was taken */
  guessedYear: boolean;
  issues: string[];
};

const AR_DIGITS = /[٠-٩]/g;
const latin = (s: string) => s.replace(AR_DIGITS, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const isExample = (s: string) => /^\s*(مثال|مثلا|مثلًا|e\.?g)/i.test(s);
const cleanLead = (s: string) => s.replace(/^[\s\-–—•*·]+/, "").trim();

/** a date as written (d/m/y, d/m, Arabic digits, «6 ديسمبر») → ISO; no year = the nearest coming one */
export function readDate(raw: string, today: string): { iso: string; guessed: boolean } {
  const s = latin(raw).trim();
  if (!s) return { iso: "", guessed: false };
  const hasYear = /\d{4}/.test(s) || /\d{1,2}[/.-]\d{1,2}[/.-]\d{2}\b/.test(s);
  const year = Number(today.slice(0, 4));
  if (hasYear) {
    // «05/12/26» → 2026
    const short = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$/.exec(s);
    const iso = short
      ? freeDate(`${short[1]}/${short[2]}/20${short[3]}`)
      : freeDate(s.replace(/\./g, "/"));
    return { iso, guessed: false };
  }
  const iso = freeDate(s.replace(/\./g, "/"), year);
  if (!iso) return { iso: "", guessed: false };
  return { iso: iso < today ? freeDate(s.replace(/\./g, "/"), year + 1) : iso, guessed: true };
}

/** the value of a «label:» line — on the same line after the colon, or the next line that isn't an example */
function valueAfter(lines: string[], at: number): string {
  const same = lines[at]!.split(/[:：]/).slice(1).join(":").trim();
  if (same && !isExample(same)) return same;
  for (let i = at + 1; i < Math.min(lines.length, at + 3); i++) {
    const v = cleanLead(lines[i]!);
    if (!v) continue;
    if (isExample(v)) continue;
    if (/[:：]\s*$/.test(v) || /\|/.test(v) || /^(📅|🛏|📌)/u.test(v)) return "";
    return v;
  }
  return "";
}

const num = (s: string) => {
  const t = latin(s).trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

export function parseRequest(text: string, today: string): HotelRequest {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: HotelRequest = {
    hotel: "",
    checkIn: "",
    checkOut: "",
    rooms: [],
    guessedYear: false,
    issues: [],
  };
  let inRaw = "";
  let outRaw = "";
  lines.forEach((ln, i) => {
    const t = fold(ln);
    if (!out.hotel && /اسم\s*الفندق|^\W*الفندق\s*[:：]|hotel/.test(t))
      out.hotel = valueAfter(lines, i);
    else if (!inRaw && /(تاريخ\s*)?الوصول|الدخول|check\s*-?in|arrival/.test(t) && !/\|/.test(ln))
      inRaw = valueAfter(lines, i);
    else if (
      !outRaw &&
      /(تاريخ\s*)?الخروج|المغادره|check\s*-?out|departure/.test(t) &&
      !/\|/.test(ln)
    )
      outRaw = valueAfter(lines, i);
  });
  out.hotel = out.hotel.replace(/^مثال\s*[:：]?\s*/, "").trim();
  const a = readDate(inRaw, today);
  const b = readDate(outRaw, today);
  out.checkIn = a.iso;
  out.checkOut = b.iso;
  out.guessedYear = a.guessed || b.guessed;
  if (inRaw && !a.iso) out.issues.push(`تاريخ الوصول «${inRaw}» مش مفهوم — اكتبه يوم/شهر/سنة`);
  if (outRaw && !b.iso) out.issues.push(`تاريخ الخروج «${outRaw}» مش مفهوم — اكتبه يوم/شهر/سنة`);
  // a departure without a year that falls before the arrival belongs to the year after (stay over new year)
  if (out.checkIn && out.checkOut && out.checkOut <= out.checkIn && b.guessed)
    out.checkOut = `${Number(out.checkOut.slice(0, 4)) + 1}${out.checkOut.slice(4)}`;

  lines.forEach((ln, i) => {
    if (!ln.includes("|")) return;
    const body = cleanLead(ln);
    if (isExample(body)) return;
    const cells = body.split("|").map((c) => c.trim());
    if (/نوع\s*الغرف/.test(fold(cells[0] ?? ""))) return; // the header line
    if (cells.every((c) => !c)) return;
    const issues: string[] = [];
    const type = cleanLead(cells[0] ?? "");
    const names = (cells[1] ?? "")
      .split(/\s*\+\s*|\s*[،,]\s*|\s+و\s+(?=\S)/)
      .map((n) => n.trim())
      .filter(Boolean);
    const kidsRaw = (cells[2] ?? "").trim();
    const kids = kidsRaw ? num(kidsRaw) : null;
    if (kidsRaw && kids === null) issues.push(`عدد الأطفال «${kidsRaw}» مش رقم`);
    const ages = latin(cells[3] ?? "")
      .split(/[\s،,\-/و]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map(Number)
      .filter((x) => Number.isFinite(x));
    // other dates: «من 06/12 لـ 08/12» anywhere after the fourth cell
    let checkIn = "";
    let checkOut = "";
    const rest = cells.slice(4).join(" ");
    const found = latin(rest).match(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/g) ?? [];
    if (found.length >= 2) {
      const x = readDate(found[0]!, today);
      const y = readDate(found[1]!, today);
      if (x.iso && y.iso) {
        checkIn = x.iso;
        checkOut =
          y.iso <= x.iso && y.guessed ? `${Number(y.iso.slice(0, 4)) + 1}${y.iso.slice(4)}` : y.iso;
        if (x.guessed || y.guessed) out.guessedYear = true;
      } else issues.push(`تواريخ الغرفة «${rest.trim()}» مش مفهومة`);
    } else if (rest.trim())
      issues.push(`تواريخ الغرفة «${rest.trim()}» مش مفهومة — اكتبها: من يوم/شهر لـ يوم/شهر`);
    if (!type) issues.push("نوع الغرفة مش مكتوب");
    const n = kids ?? (ages.length ? ages.length : 0);
    if (kids !== null && kids !== ages.length)
      issues.push(
        `عدد الأطفال ${kids} وفيه ${ages.length} ${ages.length === 1 ? "سن" : "أعمار"} مكتوبة`,
      );
    if (ages.some((x) => x < 0 || x > 17)) issues.push("سن الطفل لازم من 0 لـ 17");
    out.rooms.push({
      line: i + 1,
      type,
      names,
      kids: kids ?? (ages.length ? n : null),
      ages,
      checkIn,
      checkOut,
      issues,
    });
  });
  if (!out.hotel) out.issues.push("اسم الفندق مش مكتوب");
  if (!out.checkIn || !out.checkOut) out.issues.push("تاريخ الوصول أو الخروج ناقص");
  else if (out.checkOut <= out.checkIn) out.issues.push("تاريخ الخروج لازم يكون بعد الوصول");
  if (!out.rooms.length) out.issues.push("مفيش ولا غرفة مكتوبة — كل غرفة في سطر فيه «|»");
  return out;
}

// ------------------------------------------------------------------ the hotel
export type HotelHit<T> = { hotel: T; score: number };

/** similarity 0..1 of two names (letters folded; words in any order; small typos forgiven) */
export function nameScore(a: string, b: string): number {
  const x = fold(a).replace(/\s+/g, " ").trim();
  const y = fold(b).replace(/\s+/g, " ").trim();
  if (!x || !y) return 0;
  if (x === y) return 1;
  const wa = x.split(" ");
  const wb = y.split(" ");
  // each written word against its best word of the name
  const best = wa.map((w) =>
    Math.max(...wb.map((v) => 1 - lev(w, v) / Math.max(w.length, v.length))),
  );
  const words = best.reduce((n, s) => n + s, 0) / wa.length;
  const whole = 1 - lev(x, y) / Math.max(x.length, y.length);
  const inside = y.includes(x) || x.includes(y) ? 0.9 : 0;
  return Math.max(words * 0.95, whole, inside);
}

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length]!;
}

/** the closest hotels to a written name (best first; under 0.55 = not a match) */
export function hotelMatches<T extends { name: string }>(
  written: string,
  hotels: readonly T[],
  max = 3,
): HotelHit<T>[] {
  return hotels
    .map((h) => ({ hotel: h, score: nameScore(written, h.name) }))
    .filter((h) => h.score >= 0.55)
    .sort((p, q) => q.score - p.score)
    .slice(0, max);
}

/** sure enough to take it without asking: one clear best */
export const sureMatch = <T>(hits: readonly HotelHit<T>[]) =>
  hits.length > 0 &&
  hits[0]!.score >= 0.85 &&
  (hits.length < 2 || hits[0]!.score - hits[1]!.score >= 0.1);

// ------------------------------------------------------------------ room types
/** every distinct room type written, in order */
export const writtenTypes = (req: HotelRequest) => [
  ...new Map(req.rooms.filter((r) => r.type).map((r) => [fold(r.type), r.type])).values(),
];

/** the hotel's type each written type most likely means ("" = unknown → the agent picks) */
export function guessTypes(
  written: readonly string[],
  labels: readonly string[],
): Record<string, string> {
  return Object.fromEntries(written.map((w) => [w, guessType(w, labels)]));
}

// ------------------------------------------------------------------ periods
export type ReqPeriod = { checkIn: string; checkOut: string; rooms: ReqRoom[] };

/** the rooms grouped by their dates: the request's own dates first, then the others by date */
export function requestPeriods(req: HotelRequest): ReqPeriod[] {
  const by = new Map<string, ReqPeriod>();
  const main = `${req.checkIn}|${req.checkOut}`;
  by.set(main, { checkIn: req.checkIn, checkOut: req.checkOut, rooms: [] });
  for (const r of req.rooms) {
    const ci = r.checkIn || req.checkIn;
    const co = r.checkOut || req.checkOut;
    const k = `${ci}|${co}`;
    if (!by.has(k)) by.set(k, { checkIn: ci, checkOut: co, rooms: [] });
    by.get(k)!.rooms.push(r);
  }
  const [first, ...rest] = [...by.values()];
  return [
    first!,
    ...rest.sort(
      (a, b) => a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut),
    ),
  ].filter((p, i) => i === 0 || p.rooms.length);
}

const info = (r: ReqRoom): RoomInfo => ({ name: r.names.join(" + "), phone: "", notes: "" });

/**
 * Lays the request on a contracted hotel: `base` = the card's line with the hotel picked (its room types, qty 0).
 * One line per pair of dates (the first keeps the card's key, the others are its periods), the rooms counted per
 * type, each room's guests on its slot and its children as new child travellers placed in that room.
 */
export function buildContracted(
  req: HotelRequest,
  base: HotelLine,
  typeOf: (written: string) => RoomPick | undefined,
  pax: readonly Pax[],
): { lines: HotelLine[]; kids: Pax[]; skipped: number } {
  const kids: Pax[] = [];
  let skipped = 0;
  const lines = requestPeriods(req).map((p, i) => {
    const types = new Map(base.rooms.map((r) => [r.id, { ...r, qty: 0 }]));
    const roomInfo: Record<string, RoomInfo> = {};
    const mine: { slot: string; ages: number[] }[] = [];
    for (const r of p.rooms) {
      const t = typeOf(r.type);
      const cur = t && (types.get(t.id) ?? { ...t, qty: 0 });
      if (!cur) {
        skipped++;
        continue;
      }
      cur.qty += 1;
      types.set(cur.id, cur);
      const slot = slotId(cur.id, cur.qty);
      if (r.names.length) roomInfo[slot] = info(r);
      if (r.ages.length) mine.push({ slot, ages: r.ages });
    }
    const rooms = [...types.values()];
    const assign = autoAssign(
      pax.filter((x) => x.type === "adult"),
      rooms,
    );
    for (const m of mine)
      for (const age of m.ages) {
        const kid = newPax({ type: "child", age: String(age) });
        kids.push(kid);
        assign[kid.key] = m.slot;
      }
    const line: HotelLine = {
      ...base,
      key: i === 0 ? base.key : nextKey(),
      checkIn: p.checkIn,
      checkOut: p.checkOut,
      rooms,
      roomInfo,
      roomMode: "each",
      assign,
      ...(mine.length > 0 ? { manualAssign: true } : {}),
      sold: "",
      units: {},
      quoted: { total: null, min: null, ready: false },
    };
    if (i > 0) {
      const { addons: _a, ...rest } = line;
      return { ...rest, periodOf: base.key } as HotelLine;
    }
    const { periodOf: _p, ...rest } = line;
    return rest as HotelLine;
  });
  return { lines, kids, skipped };
}

/** The same request as an outside hotel (the agent chose «خارجي»): room lines by written type, children on them. */
export function buildExternal(
  req: HotelRequest,
  base: ExternalHotelLine,
  hotelName: string,
): ExternalHotelLine[] {
  return requestPeriods(req).map((p, i) => {
    const rooms: ExtRoom[] = [];
    const roomInfo: Record<string, RoomInfo> = {};
    for (const r of p.rooms) {
      const label = r.type.trim() || "غرفة";
      let line = rooms.find((x) => fold(x.room) === fold(label));
      if (!line) {
        line = { key: nextKey(), room: label, qty: 0, cost: "", sell: "", children: [] };
        rooms.push(line);
      }
      line.qty += 1;
      line.children = [...(line.children ?? []), [...r.ages]];
      if (r.names.length) roomInfo[`${line.key}#${line.qty}`] = info(r);
    }
    for (const r of rooms) if ((r.children ?? []).every((c) => !c.length)) delete r.children;
    const line: ExternalHotelLine = {
      ...base,
      key: i === 0 ? base.key : nextKey(),
      hotelName,
      checkIn: p.checkIn,
      checkOut: p.checkOut,
      rooms: rooms.length ? rooms : base.rooms,
      roomInfo,
    };
    if (i > 0) {
      const { addons: _a, ...rest } = line;
      return { ...rest, periodOf: base.key } as ExternalHotelLine;
    }
    const { periodOf: _p, ...rest } = line;
    return rest as ExternalHotelLine;
  });
}

/** what the preview says will happen */
export function requestSummary(req: HotelRequest): {
  rooms: number;
  kids: number;
  periods: number;
  names: number;
} {
  return {
    rooms: req.rooms.length,
    kids: req.rooms.reduce((n, r) => n + r.ages.length, 0),
    periods: requestPeriods(req).length,
    names: req.rooms.filter((r) => r.names.length).length,
  };
}
