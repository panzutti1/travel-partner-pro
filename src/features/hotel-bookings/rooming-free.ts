// The customer's OWN rooming sheet (owner 2026-11-19: «3aml sheet lwa7do … mash 3iaz yast5dam templet
// bet3tei … ab3t sheet dah le system w ya7wal yafhmo»): any Excel with a header row. The columns are guessed
// from their titles (Arabic or English) and can be corrected by hand; then every row is laid on a booked
// room — by its dates / hotel to the period, by its room type to the next free room of that type — and
// gets the room's hidden key, so the usual preview and save run unchanged. Nothing new is booked from it:
// rows beyond the booked rooms are only reported.
import type { DetailRoom } from "./api";
import { groupKey, norm, readSheetDate, roomKey, typeLabel, type ParsedRow } from "./rooming";

export const FREE_FIELDS = [
  ["name", "اسم المستلم"],
  ["name2", "اسم تاني في الغرفة"],
  ["phone", "التليفون"],
  ["type", "نوع الغرفة"],
  ["number", "رقم الغرفة"],
  ["checkIn", "الدخول"],
  ["checkOut", "الخروج"],
  ["nights", "الليالي"],
  ["hotel", "الفندق"],
  ["kids", "عدد الأطفال"],
  ["ages", "سن الأطفال"],
  ["notes", "ملاحظات"],
] as const;
export type FreeField = (typeof FREE_FIELDS)[number][0];
export type FreeMap = Partial<Record<FreeField, number>>;

// checked in this order: «اسم الفندق» is the hotel, «سن الأطفال» the ages, «رقم الهاتف» the phone…
const SYNONYMS: [FreeField, string[]][] = [
  ["hotel", ["فندق", "hotel"]],
  ["ages", ["سن", "اعمار", "عمر", "age"]],
  ["kids", ["اطفال", "طفل", "children", "child", "kids", "chd"]],
  [
    "phone",
    [
      "تليفون",
      "تلفون",
      "موبايل",
      "جوال",
      "هاتف",
      "واتس",
      "phone",
      "mobile",
      "tel",
      "whatsapp",
      "contact",
    ],
  ],
  ["number", ["رقم الغرفه", "رقم غرفه", "room no", "room number", "room #", "room num"]],
  [
    "type",
    [
      "نوع",
      "الغرفه",
      "غرفه",
      "room type",
      "room",
      "type",
      "category",
      "single",
      "double",
      "sgl",
      "dbl",
    ],
  ],
  ["checkIn", ["دخول", "وصول", "check in", "checkin", "check-in", "arrival", "from", "من"]],
  [
    "checkOut",
    ["خروج", "مغادره", "check out", "checkout", "check-out", "departure", "to", "الي", "لحد"],
  ],
  ["nights", ["ليالي", "ليله", "night"]],
  ["notes", ["ملاحظ", "طلبات", "note", "remark", "comment", "request"]],
  [
    "name",
    ["اسم", "الاسم", "نزيل", "مستلم", "ضيف", "عميل", "name", "guest", "pax", "lead", "passenger"],
  ],
];

const hit = (h: string, w: string) =>
  w.length <= 3 ? h === w || h.split(" ").includes(w) : h.includes(w);

/** Columns guessed from a header row (each column used once). */
export function guessColumns(headers: readonly string[]): FreeMap {
  const out: FreeMap = {};
  const used = new Set<number>();
  for (const [field, words] of SYNONYMS)
    for (let c = 0; c < headers.length; c++) {
      if (used.has(c) || out[field] !== undefined) continue;
      const h = norm(headers[c] ?? "")
        .replace(/[_.:()]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (h && words.some((w) => hit(h, norm(w)))) {
        out[field] = c;
        used.add(c);
      }
    }
  // a second name column (two people in the room)
  const names = SYNONYMS.find(([f]) => f === "name")![1];
  for (let c = 0; c < headers.length && out.name !== undefined && out.name2 === undefined; c++) {
    const h = norm(headers[c] ?? "")
      .replace(/[_.:()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!used.has(c) && h && names.some((w) => hit(h, norm(w)))) out.name2 = c;
  }
  return out;
}

/** The header row: the first of the top rows whose titles name at least a name column + one more. */
export function findHeader(table: readonly string[][]): number {
  let best = -1;
  let score = 0;
  for (let r = 0; r < Math.min(table.length, 30); r++) {
    const g = guessColumns(table[r] ?? []);
    const n = Object.keys(g).length;
    if (g.name !== undefined && n > score) {
      best = r;
      score = n;
    }
  }
  return best;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  يناير: 1,
  فبراير: 2,
  مارس: 3,
  ابريل: 4,
  مايو: 5,
  يونيو: 6,
  يوليو: 7,
  اغسطس: 8,
  سبتمبر: 9,
  اكتوبر: 10,
  نوفمبر: 11,
  ديسمبر: 12,
};

/** A date as the customer wrote it: ISO, 3/12/2026, an Excel day number, «3 Dec 2026», «3 ديسمبر 2026». */
export function freeDate(raw: string, year = new Date().getFullYear()): string {
  const s = raw.trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (!s) return "";
  const iso = readSheetDate(s);
  if (iso) return iso;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s));
    if (n > 30000 && n < 80000)
      return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  }
  const t = norm(s).replace(/[,.-]/g, " ");
  const parts = t.split(/\s+/);
  let d = 0;
  let m = 0;
  let y = 0;
  for (const p of parts) {
    const k = MONTHS[p.slice(0, 3)] ?? MONTHS[p];
    if (k) m = k;
    else if (/^\d{4}$/.test(p)) y = Number(p);
    else if (/^\d{1,2}$/.test(p) && !d) d = Number(p);
  }
  if (!d || !m) {
    // «3/12» without a year
    const x = /^(\d{1,2})[/-](\d{1,2})$/.exec(s);
    if (!x) return "";
    [d, m] = [Number(x[1]), Number(x[2])];
  }
  return readSheetDate(`${y || year}-${m}-${d}`);
}

export type FreeRow = {
  row: number;
  name: string;
  phone: string;
  type: string;
  number: string;
  checkIn: string;
  checkOut: string;
  hotel: string;
  kids: string;
  ages: string;
  notes: string;
};

const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * The rows under the header with the chosen columns. Several rows of the same room (same room number, or a
 * row with a name only right under a room) become one room with the names joined « + ».
 */
export function freeRows(table: readonly string[][], head: number, map: FreeMap): FreeRow[] {
  const get = (r: string[], f: FreeField) => {
    const c = map[f];
    return c === undefined ? "" : (r[c] ?? "").trim();
  };
  const out: FreeRow[] = [];
  for (let i = head + 1; i < table.length; i++) {
    const r = table[i] ?? [];
    // two people in one room in two columns (owner 2026-11-19, a doctors' list): «أحمد + منى»
    const name = [get(r, "name"), get(r, "name2")].filter(Boolean).join(" + ");
    if (!r.some((x) => x.trim())) continue;
    const nights = Number(
      get(r, "nights").replace(/[٠-٩]/g, (x) => String("٠١٢٣٤٥٦٧٨٩".indexOf(x))),
    );
    const ci = freeDate(get(r, "checkIn"));
    let co = freeDate(get(r, "checkOut"));
    if (ci && !co && nights >= 1 && nights <= 60) co = plus(ci, nights);
    const row: FreeRow = {
      row: i + 1,
      name,
      phone: get(r, "phone"),
      type: get(r, "type"),
      number: get(r, "number"),
      checkIn: ci,
      checkOut: co,
      hotel: get(r, "hotel"),
      kids: get(r, "kids"),
      ages: get(r, "ages"),
      notes: get(r, "notes"),
    };
    const prev = out[out.length - 1];
    const sameRoom =
      prev && row.number && row.number === prev.number && (!row.type || row.type === prev.type);
    if (prev && sameRoom) {
      if (name) prev.name = prev.name ? `${prev.name} + ${name}` : name;
      if (!prev.phone && row.phone) prev.phone = row.phone;
      if (row.notes) prev.notes = prev.notes ? `${prev.notes}، ${row.notes}` : row.notes;
      continue;
    }
    if (!name && !row.type && !row.phone) continue;
    out.push(row);
  }
  return out;
}

// «Double», «DBL», «دبل», «مزدوج»… → one word per bed count
const KIND: [string, string[]][] = [
  ["1", ["single", "sgl", "sngl", "سنجل", "فردي", "مفرد", "سينجل"]],
  ["2", ["double", "dbl", "twin", "twn", "دبل", "مزدوج", "ثنائي", "دوبل", "توين"]],
  ["3", ["triple", "trp", "tpl", "تربل", "ثلاثي", "تريبل"]],
  ["4", ["quad", "quadruple", "qdr", "رباعي", "كواد"]],
  ["s", ["suite", "سويت", "جناح"]],
  ["f", ["family", "فاميلي", "عائلي", "عائليه"]],
];
const kindOf = (s: string) => {
  const t = norm(s);
  for (const [k, words] of KIND) if (words.some((w) => t.includes(norm(w)))) return k;
  return "";
};

/** A row beyond the booked rooms: a room to add. `period` = the booked period of its dates ("" = new dates). */
export type FreeExtra = FreeRow & { period: string; label: string };

export type FreePeriod = {
  id: string;
  hotel: string;
  check_in: string;
  check_out: string;
  rooms: readonly DetailRoom[];
  /** keys of the hidden column: «<id>|<type>#n» on a whole-booking sheet, «<type>#n» for one booking */
  grouped: boolean;
};

/** Every free row on a booked room (see the file head). */
export function assignFreeRows(
  periods: readonly FreePeriod[],
  rows: readonly FreeRow[],
  /** what the agent said each written room type means: written value (as `norm`) → booked room label */
  typeMap: Readonly<Record<string, string>> = {},
): { rows: ParsedRow[]; issues: string[]; extra: FreeExtra[] } {
  const extra: FreeExtra[] = [];
  const issues: string[] = [];
  const taken = new Map<string, number>(); // `${period}|${type}` → rooms used
  const out: ParsedRow[] = [];
  const freeIn = (p: FreePeriod, r: DetailRoom) =>
    r.qty - (taken.get(`${p.id}|${r.room_type_id}`) ?? 0);
  const typeIn = (p: FreePeriod, text: string) => {
    if (!text.trim()) return undefined;
    const t = norm(text);
    const said = typeMap[t];
    if (said) return p.rooms.find((r) => r.qty > 0 && norm(typeLabel(r)) === norm(said));
    const exact = p.rooms.find(
      (r) => norm(typeLabel(r)) === t || norm(r.name) === t || (r.code && norm(r.code) === t),
    );
    if (exact) return exact;
    const k = kindOf(text);
    return k ? p.rooms.find((r) => kindOf(`${r.name} ${r.code}`) === k) : undefined;
  };
  const onBooked = (r: FreeRow) =>
    !r.checkIn ||
    periods.some((p) => p.check_in === r.checkIn && (!r.checkOut || r.checkOut === p.check_out));
  const ordered = [...rows.filter(onBooked), ...rows.filter((r) => !onBooked(r))];
  // rows of a booked type with no room of that type left in their period (second pass below)
  const later: FreeRow[] = [];
  const place = (row: FreeRow, period: FreePeriod, room: DetailRoom, retype: string) => {
    const n = taken.get(`${period.id}|${room.room_type_id}`) ?? 0;
    taken.set(`${period.id}|${room.room_type_id}`, n + 1);
    const key = roomKey(room.room_type_id, n);
    out.push({
      row: row.row,
      key: period.grouped ? groupKey(period.id, key) : key,
      type: typeLabel(room),
      name: row.name,
      phone: row.phone,
      notes: row.notes,
      kidsCount: row.kids,
      kidsAges: row.ages,
      ...(row.checkIn || row.checkOut ? { checkIn: row.checkIn, checkOut: row.checkOut } : {}),
      ...(retype ? { retype } : {}),
      replace: true,
    });
  };
  for (const row of ordered) {
    // the period: same dates (and hotel) first, then same hotel, then any with a free room
    const hotelOk = (p: FreePeriod) =>
      !row.hotel ||
      norm(p.hotel).includes(norm(row.hotel)) ||
      norm(row.hotel).includes(norm(p.hotel));
    const byDates = periods.filter(
      (p) =>
        hotelOk(p) && row.checkIn === p.check_in && (!row.checkOut || row.checkOut === p.check_out),
    );
    const pool = (
      byDates.length ? byDates : periods.filter(hotelOk).length ? periods.filter(hotelOk) : periods
    ).filter((p) => p.rooms.some((r) => freeIn(p, r) > 0));
    let period: FreePeriod | undefined;
    let room: DetailRoom | undefined;
    for (const p of pool) {
      const t = typeIn(p, row.type);
      if (t && freeIn(p, t) > 0) {
        period = p;
        room = t;
        break;
      }
    }
    // another room type of the hotel, not booked: the room changes type (owner 2026-11-19)
    const other = typeMap[norm(row.type)];
    let retype = "";
    if (!room && other && !periods.some((x) => typeIn(x, row.type))) {
      const p = pool[0];
      const kind = kindOf(other);
      const r =
        p?.rooms.find((x) => freeIn(p, x) > 0 && kind && kindOf(`${x.name} ${x.code}`) === kind) ??
        p?.rooms.find((x) => freeIn(p, x) > 0);
      if (p && r) {
        period = p;
        room = r;
        retype = other;
      }
    }
    // a booked type whose rooms are all taken: the sheet has more of them than booked, so this row is a room to
    // add (below) — never a guest pair squeezed into a single room of another type (owner 2026-11-22)
    const typeFull = Boolean(row.type.trim()) && periods.some((x) => typeIn(x, row.type));
    if (!room && !typeFull) {
      // no type or a type we don't know: the first free room of the best period
      const p = pool[0];
      const r = p?.rooms.find((x) => freeIn(p, x) > 0);
      if (p && r) {
        if (row.type.trim())
          issues.push(
            `صف ${row.row}: نوع الغرفة «${row.type}» مش في الحجز — اتحط في ${typeLabel(r)}`,
          );
        period = p;
        room = r;
      }
    }
    if ((!period || !room) && typeFull && byDates.length) {
      // its period may still have a room of another type nobody takes: decided after every row is placed
      later.push(row);
      continue;
    }
    if (!period || !room) {
      // more rooms than booked: a room to add (to the period of its dates, or a new period)
      const at = byDates[0] ?? (row.checkIn ? undefined : (periods.find(hotelOk) ?? periods[0]));
      const said = typeMap[norm(row.type)];
      extra.push({
        ...row,
        period: at?.id ?? "",
        label:
          said ||
          (at && typeIn(at, row.type) ? typeLabel(typeIn(at, row.type)!) : "") ||
          (row.type ? "" : at?.rooms[0] ? typeLabel(at.rooms[0]) : ""),
        checkIn: row.checkIn || at?.check_in || periods[0]?.check_in || "",
        checkOut: row.checkOut || at?.check_out || periods[0]?.check_out || "",
      });
      continue;
    }
    place(row, period, room, retype);
  }
  // a booked type with more rows than rooms in a period that keeps a room of another type nobody is in: that
  // room changes type for this row instead of booking one more and paying for an empty one (owner 2026-11-22,
  // R26-00671: «baysglha 3'alt» — a single added while a double stayed empty)
  for (const row of later) {
    const p = periods.find(
      (x) => row.checkIn === x.check_in && (!row.checkOut || row.checkOut === x.check_out),
    );
    const want = periods.map((x) => typeIn(x, row.type)).find(Boolean);
    const said = typeMap[norm(row.type)];
    const free = p?.rooms.find((x) => freeIn(p, x) > 0);
    if (p && free && want) {
      place(row, p, free, said || typeLabel(want));
      issues.push(
        `صف ${row.row}: مفيش ${typeLabel(want)} فاضية في الفترة دي — ${typeLabel(free)} فاضية هتتحول ${typeLabel(want)}`,
      );
      continue;
    }
    extra.push({
      ...row,
      period: p?.id ?? "",
      label: said || (want ? typeLabel(want) : ""),
      checkIn: row.checkIn || p?.check_in || "",
      checkOut: row.checkOut || p?.check_out || "",
    });
  }
  // the customer's list is the whole list: a booked room nobody is in gets cleared (no old names left over)
  for (const p of periods)
    for (const r of p.rooms)
      for (let n = taken.get(`${p.id}|${r.room_type_id}`) ?? 0; n < r.qty; n++) {
        const key = roomKey(r.room_type_id, n);
        out.push({
          row: 0,
          key: p.grouped ? groupKey(p.id, key) : key,
          type: typeLabel(r),
          name: "",
          phone: "",
          notes: "",
          replace: true,
        });
      }
  return { rows: out, issues, extra };
}

/** Every room type the booking has (labels), once. */
export function bookedTypes(periods: readonly FreePeriod[]): string[] {
  return [...new Set(periods.flatMap((p) => p.rooms.filter((r) => r.qty > 0).map(typeLabel)))];
}

/** The booked room type a written value most likely means («DBL», «Double», «دبل» → «دبل (DBL)»); "" = don't know. */
export function guessType(value: string, labels: readonly string[]): string {
  const t = norm(value);
  if (!t) return "";
  const exact = labels.find(
    (l) =>
      norm(l) === t ||
      norm(l)
        .split(/[ ()]+/)
        .includes(t),
  );
  if (exact) return exact;
  const k = kindOf(value);
  return (k && labels.find((l) => kindOf(l) === k)) || "";
}

/** The different values written in one column (first 2000 rows under the header), in order. */
export function columnValues(table: readonly string[][], head: number, col: number): string[] {
  const seen = new Map<string, string>();
  for (const r of table.slice(head + 1, head + 2001)) {
    const v = (r[col] ?? "").trim();
    if (v && !seen.has(norm(v))) seen.set(norm(v), v);
  }
  return [...seen.values()];
}

/** The choices for a written room type: the booked types first, then the hotel's others. */
export const freeTypes = (booked: readonly string[], all: readonly string[]) => ({
  booked,
  other: all.filter((l) => !booked.includes(l)),
});
