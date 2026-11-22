// Rooming list (شيت المستلمين): the booking team sends the customer a sheet with one row per room,
// the customer fills receiver name / phone / children (count + ages) / notes, and the filled sheet is
// imported back. Works for any number of rooms; above GROUP_ROOMS it is only shown as a group.
// This file holds the pure logic (rows, matching, preview); rooming-excel.ts reads/writes the .xlsx.
import type { BookingDetail, DetailRoom, RoomingImportLine } from "./api";

/** More rooms than this is a group: the sheet is suggested and names may come after sending. */
export const GROUP_ROOMS = 10;

export const roomCount = (rooms: readonly { qty: number }[]) =>
  rooms.reduce((s, r) => s + r.qty, 0);
export const isGroup = (rooms: readonly { qty: number }[]) => roomCount(rooms) > GROUP_ROOMS;

/** Hidden key written next to every room row so a re-ordered sheet still lands on the right room. */
export const roomKey = (typeId: string, index: number) => `${typeId}#${index + 1}`;
export function parseKey(key: string): { typeId: string; index: number } | null {
  const m = /^([0-9a-f-]{36})#(\d{1,3})$/i.exec(key.trim());
  return m?.[1] && m[2] ? { typeId: m[1].toLowerCase(), index: Number(m[2]) - 1 } : null;
}

export const typeLabel = (r: { name: string; code: string }) =>
  r.code && r.code !== r.name ? `${r.name} (${r.code})` : r.name;

const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * The booking as the rooming sheet sees it: a contracted hotel as it is; an outside hotel (owner 2026-11-18)
 * with its room lines as rooms and its own dates / meal / hotel name. Null when there are no rooms to name.
 */
export function roomingView(b: BookingDetail): BookingDetail | null {
  if (b.kind === "hotel") return b;
  const rooms = b.ext_rooms;
  if (b.service?.kind !== "hotel" || !rooms?.length) return null;
  const d = (b.service.details ?? {}) as Record<string, unknown>;
  const ci = str(d["check_in"]) || b.check_in;
  const co = str(d["check_out"]) || b.check_out;
  const nights =
    Number(d["nights"]) || Math.max(0, Math.round((Date.parse(co) - Date.parse(ci)) / 86400000));
  return {
    ...b,
    rooms,
    is_group: isGroup(rooms),
    check_in: ci,
    check_out: co,
    nights,
    meal_plan: str(d["meal_plan"]) || b.meal_plan,
    hotel: { ...b.hotel, name: str(d["hotel_name"]) || b.hotel.name },
  };
}

const pad = (a: readonly string[] | undefined, n: number) =>
  Array.from({ length: n }, (_, i) => (a?.[i] ?? "").trim());

export type SheetRoom = {
  key: string;
  typeId: string;
  type: string;
  number: number;
  name: string;
  phone: string;
  notes: string;
  /** children's ages in this room */
  kids: number[];
};

const kidsOf = (r: DetailRoom, i: number) =>
  (Array.isArray(r.child_ages?.[i]) ? r.child_ages![i]! : []).map(Number).filter(Number.isFinite);
const sameKids = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
/** «5، 8» for the sheet and the preview */
export const agesText = (a: readonly number[]) => a.join("، ");

/**
 * Children cells of one row: count + ages («5، 8» / «5,8» / «5 8»). Both blank = keep the booking's;
 * a count of 0 = no children; ages without a count count themselves.
 */
export function readKids(count: string, ages: string): { kids: number[] | null; error?: string } {
  const c = count.trim();
  const list = ages
    .trim()
    .split(/[\s,،؛;/|+-]+/)
    .filter(Boolean)
    .map((x) => Number(x.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))));
  if (!c && list.length === 0) return { kids: null };
  if (list.some((a) => !Number.isFinite(a) || a < 0 || a > 17.99))
    return { kids: null, error: "سن الطفل لازم يبقى من 0 لحد 17" };
  const n = c ? Number(c.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))) : list.length;
  if (!Number.isInteger(n) || n < 0 || n > 9) return { kids: null, error: "عدد الأطفال مش مظبوط" };
  if (n !== list.length)
    return {
      kids: null,
      error:
        n > list.length ? `اكتب سن كل طفل (${n} أطفال)` : `عدد الأطفال ${n} وفيه ${list.length} سن`,
    };
  return { kids: list };
}

/** One row per booked room, in the booking's room-type order. */
export function sheetRooms(rooms: readonly DetailRoom[]): SheetRoom[] {
  return rooms.flatMap((r) => {
    const names = pad(r.guest_names, r.qty);
    const phones = pad(r.guest_phones, r.qty);
    const notes = pad(r.guest_notes, r.qty);
    return names.map((name, i) => ({
      key: roomKey(r.room_type_id, i),
      typeId: r.room_type_id,
      type: typeLabel(r),
      number: i + 1,
      name,
      phone: phones[i] ?? "",
      notes: notes[i] ?? "",
      kids: kidsOf(r, i),
    }));
  });
}

/** A data row read back from the sheet (1-based Excel row number for messages). */
export type ParsedRow = {
  row: number;
  key: string;
  type: string;
  name: string;
  phone: string;
  notes: string;
  /** «عدد الأطفال» and «سن الأطفال» cells (missing in older sheets) */
  kidsCount?: string;
  kidsAges?: string;
  /** «الدخول» / «الخروج» of the room on the whole-booking sheet (yyyy-mm-dd; "" = not typed) */
  checkIn?: string;
  checkOut?: string;
  /** the customer's sheet put another room type of the hotel on this room (its label): the room changes type */
  retype?: string;
  /** the customer's own sheet is the whole list: a blank cell clears the room (ours: blank = keep) */
  replace?: boolean;
};

/** A date typed in the sheet: 2026-12-03, 3/12/2026, 3-12-2026, ٣/١٢/٢٠٢٦ → yyyy-mm-dd ("" if not a date). */
export function readSheetDate(raw: string): string {
  const s = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\s+/g, "");
  if (!s) return "";
  let y = 0;
  let m = 0;
  let d = 0;
  let x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s))) {
    [d, m, y] = [Number(x[1]), Number(x[2]), Number(x[3])];
    if (y < 100) y += 2000;
  } else return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return dt.toISOString().slice(0, 10);
}

export type PlannedRoom = {
  typeId: string;
  type: string;
  number: number;
  name: string;
  phone: string;
  notes: string;
  kids: number[];
  status: "new" | "changed" | "same" | "empty" | "added";
};
export type RoomingIssue = { row: number | null; level: "error" | "warn"; message: string };
export type RoomingPlan = {
  lines: RoomingImportLine[];
  rooms: PlannedRoom[];
  issues: RoomingIssue[];
  total: number;
  filled: number;
  changed: number;
  /** rooms whose children changed (the children are priced again) */
  kidsChanged: number;
  added: { type: string; count: number; value: number }[];
  addedValue: number;
  ok: boolean;
};

export const norm = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function matchType(rooms: readonly DetailRoom[], text: string): DetailRoom | undefined {
  const t = norm(text);
  if (!t) return undefined;
  return rooms.find((r) => norm(typeLabel(r)) === t || norm(r.name) === t || norm(r.code) === t);
}

/**
 * Lay the sheet over the booking. Rows with a key go to their room; a blank cell keeps what the
 * booking already has. Rows without a key but with a booked room type and a name are extra rooms.
 */
export function planImport(rooms: readonly DetailRoom[], rows: readonly ParsedRow[]): RoomingPlan {
  const issues: RoomingIssue[] = [];
  const base = new Map(
    rooms.map((r) => [
      r.room_type_id.toLowerCase(),
      {
        room: r,
        names: pad(r.guest_names, r.qty),
        phones: pad(r.guest_phones, r.qty),
        notes: pad(r.guest_notes, r.qty),
        kids: Array.from({ length: r.qty }, (_, i) => kidsOf(r, i)),
        extra: [] as { name: string; phone: string; notes: string; kids: number[] }[],
      },
    ]),
  );
  const seen = new Set<string>();
  let used = 0;

  for (const row of rows) {
    const name = row.name.trim();
    const phone = row.phone.trim();
    const notes = row.notes.trim();
    const kr = readKids(row.kidsCount ?? "", row.kidsAges ?? "");
    if (kr.error) {
      issues.push({ row: row.row, level: "error", message: `صف ${row.row}: ${kr.error}` });
      continue;
    }
    const blank = !name && !phone && !notes && kr.kids === null;
    const k = row.key ? parseKey(row.key) : null;
    if (k) {
      const t = base.get(k.typeId);
      if (!t) {
        issues.push({
          row: row.row,
          level: "warn",
          message: `صف ${row.row}: غرفة مش من الحجز ده، اتجاهلت`,
        });
        continue;
      }
      used += 1;
      if (k.index >= t.room.qty) {
        if (!blank && name) t.extra.push({ name, phone, notes, kids: kr.kids ?? [] });
        continue;
      }
      const key = roomKey(k.typeId, k.index);
      if (seen.has(key)) {
        issues.push({
          row: row.row,
          level: "warn",
          message: `صف ${row.row}: نفس الغرفة متكررة، اتاخد أول صف`,
        });
        continue;
      }
      seen.add(key);
      if (name || row.replace) t.names[k.index] = name;
      if (phone || row.replace) t.phones[k.index] = phone;
      if (notes || row.replace) t.notes[k.index] = notes;
      if (kr.kids) t.kids[k.index] = kr.kids;
      continue;
    }
    if (blank) continue;
    const r = matchType(rooms, row.type);
    if (!r) {
      issues.push({
        row: row.row,
        level: "error",
        message: row.type.trim()
          ? `صف ${row.row}: نوع الغرفة «${row.type.trim()}» مش في الحجز — أضفه من ملف الحجز الأول`
          : `صف ${row.row}: اختار نوع الغرفة للصف الزيادة`,
      });
      continue;
    }
    used += 1;
    if (!name) {
      issues.push({
        row: row.row,
        level: "warn",
        message: `صف ${row.row}: غرفة زيادة من غير اسم، اتجاهلت`,
      });
      continue;
    }
    base.get(r.room_type_id.toLowerCase())!.extra.push({ name, phone, notes, kids: kr.kids ?? [] });
  }

  if (used === 0 && issues.length === 0)
    issues.push({ row: null, level: "error", message: "الشيت فاضي أو مش شيت مستلمين الحجز ده" });

  const planned: PlannedRoom[] = [];
  const lines: RoomingImportLine[] = [];
  const added: RoomingPlan["added"] = [];
  let changed = 0;
  let kidsChanged = 0;
  for (const t of base.values()) {
    const r = t.room;
    const before = {
      n: pad(r.guest_names, r.qty),
      p: pad(r.guest_phones, r.qty),
      o: pad(r.guest_notes, r.qty),
    };
    const max = r.max_children;
    let typeKids = false;
    [...t.kids, ...t.extra.map((x) => x.kids)].forEach((kids, i) => {
      if (max !== undefined && kids.length > max)
        issues.push({
          row: null,
          level: "error",
          message: `${typeLabel(r)} ${i + 1}: ${kids.length} أطفال — الغرفة دي تاخد ${max} بس`,
        });
    });
    t.names.forEach((name, i) => {
      const kidsDiff = !sameKids(t.kids[i] ?? [], kidsOf(r, i));
      if (kidsDiff) {
        kidsChanged += 1;
        typeKids = true;
      }
      const diff =
        name !== before.n[i] ||
        t.phones[i] !== before.p[i] ||
        t.notes[i] !== before.o[i] ||
        kidsDiff;
      const status: PlannedRoom["status"] = !name
        ? "empty"
        : !diff
          ? "same"
          : before.n[i]
            ? "changed"
            : "new";
      if (diff) changed += 1;
      planned.push({
        typeId: r.room_type_id,
        type: typeLabel(r),
        number: i + 1,
        name,
        phone: t.phones[i] ?? "",
        notes: t.notes[i] ?? "",
        kids: t.kids[i] ?? [],
        status,
      });
    });
    if (t.extra.some((x) => x.kids.length)) typeKids = true;
    t.extra.forEach((x, j) =>
      planned.push({
        typeId: r.room_type_id,
        type: typeLabel(r),
        number: r.qty + j + 1,
        ...x,
        status: "added",
      }),
    );
    if (t.extra.length)
      added.push({
        type: typeLabel(r),
        count: t.extra.length,
        value: t.extra.length * r.unit_total,
      });
    lines.push({
      room_type_id: r.room_type_id,
      names: [...t.names, ...t.extra.map((x) => x.name)],
      phones: [...t.phones, ...t.extra.map((x) => x.phone)],
      notes: [...t.notes, ...t.extra.map((x) => x.notes)],
      // sent only when they changed: the children are priced again (extra money for the customer)
      ...(typeKids ? { children: [...t.kids, ...t.extra.map((x) => x.kids)] } : {}),
    });
  }
  const filled = planned.filter((p) => p.name).length;
  const nothing = changed === 0 && added.length === 0;
  if (nothing && !issues.some((i) => i.level === "error"))
    issues.push({ row: null, level: "warn", message: "مفيش أي تغيير عن اللي في الحجز" });
  return {
    lines,
    rooms: planned,
    issues,
    total: planned.length,
    filled,
    changed,
    kidsChanged,
    added,
    addedValue: added.reduce((s, a) => s + a.value, 0),
    ok: !issues.some((i) => i.level === "error") && !nothing,
  };
}

// ------------------------------------------------------------------ one sheet for the whole booking
// A booking may hold the same hotel more than once with other dates («فترة تانية», owner 2026-11-19). The customer
// gets ONE sheet: every room of every period, each row carrying its period and a hidden key «<reservation>|<type>#n».

/** Every hotel period of the booking (contracted and outside), as the sheet sees them, in date order. */
export function groupViews(members: readonly (BookingDetail | undefined)[]): BookingDetail[] {
  return members
    .filter((m): m is BookingDetail => Boolean(m) && m!.stage !== "cancelled")
    .map(roomingView)
    .filter((v): v is BookingDetail => Boolean(v) && v!.rooms.length > 0)
    .sort((a, b) => a.check_in.localeCompare(b.check_in) || a.ref.localeCompare(b.ref));
}

export const groupKey = (reservationId: string, key: string) => `${reservationId}|${key}`;

/** The rows of a whole-booking sheet, split by period (the key's reservation part removed). */
export function splitGroupRows(rows: readonly ParsedRow[]): Map<string, ParsedRow[]> {
  const out = new Map<string, ParsedRow[]>();
  for (const r of rows) {
    const m = /^([0-9a-f-]{36}|L\d+)\|(.+)$/i.exec(r.key.trim());
    if (!m?.[1] || !m[2]) continue;
    const id = m[1].startsWith("L") ? m[1] : m[1].toLowerCase();
    out.set(id, [...(out.get(id) ?? []), { ...r, key: m[2] }]);
  }
  return out;
}

/** «3 ديسمبر ← 6 ديسمبر · 3 ليالي» for a period. */
export function periodLabel(
  v: Pick<BookingDetail, "check_in" | "check_out" | "nights">,
  fmt: (d: string) => string,
) {
  return `${fmt(v.check_in)} ← ${fmt(v.check_out)} · ${v.nights} ${v.nights === 1 ? "ليلة" : "ليالي"}`;
}

// ------------------------------------------------------------------ the sheet made in «إنشاء حجز»
// Before the booking exists the whole-booking sheet carries one period per hotel line («L<line key>») with
// its hotel and dates; uploaded on the booking page each period finds its booked service by hotel + dates.

export type DraftPeriod = { id: string; hotel: string; check_in: string; check_out: string };

const fold = (s: string) => norm(s);

/** Booked periods for the periods of a sheet made before booking (same hotel name and dates, each once). */
export function matchDraftPeriods(
  periods: readonly DraftPeriod[],
  views: readonly BookingDetail[],
): Map<string, BookingDetail> {
  const out = new Map<string, BookingDetail>();
  const used = new Set<string>();
  for (const p of periods) {
    const v = views.find(
      (x) =>
        !used.has(x.reservation_id) &&
        fold(x.hotel.name) === fold(p.hotel) &&
        x.check_in === p.check_in &&
        x.check_out === p.check_out,
    );
    if (!v) continue;
    used.add(v.reservation_id);
    out.set(p.id, v);
  }
  return out;
}

/**
 * An outside hotel's rooms had no ids before booking: the draft keys them «x<line index>#n». Point them at
 * the booked room of that index (or of the same room label).
 */
export function translateDraftRows(rows: readonly ParsedRow[], view: BookingDetail): ParsedRow[] {
  return rows.map((r) => {
    const m = /^x(\d+)#(\d{1,3})$/.exec(r.key.trim());
    if (!m) return r;
    const byLabel = view.rooms.find((x) => fold(typeLabel(x)) === fold(r.type));
    const room = view.rooms[Number(m[1])] ?? byLabel;
    return { ...r, key: room ? roomKey(room.room_type_id, Number(m[2]) - 1) : "" };
  });
}

// ------------------------------------------------------------------ one confirmation for every period
/** Who confirms this hotel stay: the hotel itself (contracted or outside bought direct) or the company. */
export function hotelSourceKey(d: BookingDetail): string | null {
  if (d.kind === "hotel") return d.hotel?.id ? `h:${d.hotel.id}` : null;
  if (d.service?.kind !== "hotel") return null;
  const det = (d.service.details ?? {}) as Record<string, unknown>;
  const hid = typeof det["hotel_id"] === "string" ? det["hotel_id"] : "";
  if (det["channel"] !== "intermediary" && hid) return `h:${hid}`;
  const name = typeof det["hotel_name"] === "string" ? det["hotel_name"] : (d.service.title ?? "");
  return `s:${d.service.supplier?.id ?? ""}|${fold(name)}`;
}

/** The other periods of the same hotel in the booking still waiting for the hotel / company. */
export function samePeriodsWaiting(
  d: BookingDetail,
  members: readonly (BookingDetail | undefined)[],
): BookingDetail[] {
  const k = hotelSourceKey(d);
  if (!k) return [];
  return members.filter(
    (m): m is BookingDetail =>
      Boolean(m) &&
      m!.reservation_id !== d.reservation_id &&
      ["awaiting", "hotel_confirmation"].includes(m!.stage) &&
      hotelSourceKey(m!) === k,
  );
}

// ------------------------------------------------------------------ dates changed in the sheet
export type SheetDates =
  | { kind: "none" }
  /** every room of the period got the same new dates: the period's dates change */
  | { kind: "period"; checkIn: string; checkOut: string }
  /** only some rooms: they can't move by themselves after booking */
  | { kind: "partial"; rooms: string[] };

/** What the «الدخول / الخروج» cells of one booked period say (rows already split to that period). */
export function sheetDates(view: BookingDetail, rows: readonly ParsedRow[]): SheetDates {
  const rooms = sheetRooms(view.rooms);
  const byKey = new Map(rows.map((r) => [r.key.trim().toLowerCase(), r]));
  const pairs = rooms.map((x) => {
    const r = byKey.get(x.key.toLowerCase());
    const a = r?.checkIn || view.check_in;
    const b = r?.checkOut || view.check_out;
    return { room: `${x.type} ${x.number}`, a, b };
  });
  const changed = pairs.filter((p) => p.a !== view.check_in || p.b !== view.check_out);
  if (!changed.length) return { kind: "none" };
  const first = changed[0]!;
  if (changed.length === pairs.length && changed.every((p) => p.a === first.a && p.b === first.b)) {
    const n = Math.round((Date.parse(first.b) - Date.parse(first.a)) / 86400000);
    if (n >= 1 && n <= 60) return { kind: "period", checkIn: first.a, checkOut: first.b };
  }
  return { kind: "partial", rooms: changed.map((p) => p.room) };
}

// ------------------------------------------------------------------ a room changing type (customer's sheet)
/**
 * A booked contracted period whose sheet puts other room types on some rooms (owner 2026-11-19: «single …
 * yegeb koll 25tyrat room al mwgoda fel hotel»): the rooms for `hotel_booking_amend` — each retyped room
 * leaves its type (with its name, phone, note, children) and joins the new one. Null = nothing retyped.
 */
export function retypedRooms(
  view: BookingDetail,
  plan: RoomingPlan,
  rows: readonly ParsedRow[],
  idOf: (label: string) => string | undefined,
): {
  rooms: {
    room_type_id: string;
    qty: number;
    guest_names: string[];
    guest_phones: string[];
    guest_notes: string[];
    children: number[][];
  }[];
  moves: { from: string; to: string }[];
  unknown: string[];
} | null {
  const moving = rows.filter((r) => r.retype && parseKey(r.key));
  if (!moving.length) return null;
  type Slot = { name: string; phone: string; note: string; kids: number[] };
  const types = new Map<string, Slot[]>();
  for (const r of view.rooms) {
    const l = plan.lines.find((x) => x.room_type_id === r.room_type_id);
    const qty = Math.max(r.qty, l?.names.length ?? 0);
    types.set(
      r.room_type_id,
      Array.from({ length: qty }, (_, i) => ({
        name: l?.names[i] ?? r.guest_names[i] ?? "",
        phone: l?.phones[i] ?? r.guest_phones?.[i] ?? "",
        note: l?.notes[i] ?? r.guest_notes?.[i] ?? "",
        kids: l?.children?.[i] ?? r.child_ages?.[i] ?? [],
      })),
    );
  }
  const moves: { from: string; to: string }[] = [];
  const unknown: string[] = [];
  const gone = new Set<string>();
  const added: [string, Slot][] = [];
  for (const r of moving) {
    const k = parseKey(r.key)!;
    const to = idOf(r.retype!);
    const from = view.rooms.find((x) => x.room_type_id.toLowerCase() === k.typeId);
    if (!to || !from) {
      unknown.push(r.retype!);
      continue;
    }
    if (to.toLowerCase() === k.typeId) continue;
    const slot = types.get(from.room_type_id)?.[k.index];
    if (!slot) continue;
    gone.add(`${from.room_type_id}#${k.index}`);
    added.push([to, slot]);
    moves.push({ from: `${typeLabel(from)} ${k.index + 1}`, to: r.retype! });
  }
  if (!moves.length) return unknown.length ? { rooms: [], moves, unknown } : null;
  const out = new Map<string, Slot[]>();
  for (const [id, slots] of types)
    out.set(
      id,
      slots.filter((_, i) => !gone.has(`${id}#${i}`)),
    );
  for (const [id, slot] of added) out.set(id, [...(out.get(id) ?? []), slot]);
  return {
    rooms: [...out.entries()]
      .filter(([, slots]) => slots.length > 0)
      .map(([id, slots]) => ({
        room_type_id: id,
        qty: slots.length,
        guest_names: slots.map((x) => x.name),
        guest_phones: slots.map((x) => x.phone),
        guest_notes: slots.map((x) => x.note),
        children: slots.map((x) => x.kids),
      })),
    moves,
    unknown,
  };
}

/**
 * Outside hotel (owner 2026-11-22: «momkan yadaf 3'orfaa gedidaa w yas3rhaa 3ady»): a room the customer's sheet puts
 * on another type leaves its room line (with name, phone, note, children) and joins the line of that name — or a
 * NEW line the agent prices (`isNew`). Null = nothing retyped.
 */
export type ExtSlot = { name: string; phone: string; note: string; kids: number[] };
export type ExtRetype = {
  /** every room line after the move: the booked ones in order, then the new ones */
  lines: { label: string; index: number | null; isNew: boolean; slots: ExtSlot[] }[];
  moves: { from: string; to: string }[];
  newLabels: string[];
};
export function retypedExternal(
  view: BookingDetail,
  plan: RoomingPlan,
  rows: readonly ParsedRow[],
): ExtRetype | null {
  const moving = rows.filter((r) => r.retype && parseKey(r.key));
  if (!moving.length) return null;
  const norm = (x: string) => x.trim().toLowerCase();
  const lines: ExtRetype["lines"] = view.rooms.map((r, index) => {
    const l = plan.lines.find((x) => x.room_type_id === r.room_type_id);
    const qty = Math.max(r.qty, l?.names.length ?? 0);
    return {
      label: typeLabel(r),
      index,
      isNew: false,
      slots: Array.from({ length: qty }, (_, i) => ({
        name: l?.names[i] ?? r.guest_names[i] ?? "",
        phone: l?.phones[i] ?? r.guest_phones?.[i] ?? "",
        note: l?.notes[i] ?? r.guest_notes?.[i] ?? "",
        kids: l?.children?.[i] ?? r.child_ages?.[i] ?? [],
      })),
    };
  });
  const gone = new Set<string>();
  const moved: { to: string; slot: ExtSlot }[] = [];
  const moves: ExtRetype["moves"] = [];
  for (const r of moving) {
    const k = parseKey(r.key)!;
    const fromIdx = view.rooms.findIndex((x) => x.room_type_id.toLowerCase() === k.typeId);
    const slot = lines[fromIdx]?.slots[k.index];
    if (fromIdx < 0 || !slot) continue;
    if (norm(lines[fromIdx]!.label) === norm(r.retype!)) continue;
    gone.add(`${fromIdx}#${k.index}`);
    moved.push({ to: r.retype!.trim(), slot });
    moves.push({ from: `${lines[fromIdx]!.label} ${k.index + 1}`, to: r.retype!.trim() });
  }
  if (!moves.length) return null;
  const out: ExtRetype["lines"] = lines.map((l, i) => ({
    ...l,
    slots: l.slots.filter((_, j) => !gone.has(`${i}#${j}`)),
  }));
  for (const m of moved) {
    let t = out.find((l) => norm(l.label) === norm(m.to));
    if (!t) {
      t = { label: m.to, index: null, isNew: true, slots: [] };
      out.push(t);
    }
    t.slots.push(m.slot);
  }
  return {
    lines: out.filter((l) => l.slots.length > 0),
    moves,
    newLabels: out.filter((l) => l.isNew && l.slots.length > 0).map((l) => l.label),
  };
}
