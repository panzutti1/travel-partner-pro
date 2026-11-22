// The rooms sheet as a table (owner 2026-11-22: «شيت شيت بجد وفيه فلتر وسيرش وسورت وسعر كل غرفة قدامها»): pure
// search / filter / sort over one row per room. Used by «إنشاء حجز», the booking page's typing sheet and «كشف الوصول».

export type GridFilter = "all" | "unnamed" | "named" | "kids";
export type GridSort = "no" | "date" | "name" | "type" | "price";

/** What the table needs to know about a room (the screens keep their own row data beside it). */
export type GridItem = {
  id: string;
  /** the room's place in the sheet (1-based, stable while sorting): periods first, then rooms */
  no: number;
  /** the room's number inside its period, as the rows show it («غرفة 2»); defaults to `no` */
  room?: number;
  /** the period it belongs to (1-based) and its dates — one sheet holds every period */
  period?: number;
  checkIn?: string;
  checkOut?: string;
  /** more words the search should find (the room type's shown name, …) */
  also?: string;
  type: string;
  name: string;
  phone: string;
  kids: number;
  /** the room's total over the stay (selling price); null = not priced / not shown */
  total: number | null;
};

export type GridView = { q: string; filter: GridFilter; sort: GridSort; desc: boolean };
export const GRID_DEFAULT: GridView = { q: "", filter: "all", sort: "no", desc: false };

export const FILTER_LABEL: Record<GridFilter, string> = {
  all: "كل الغرف",
  unnamed: "من غير اسم",
  named: "فيها اسم",
  kids: "فيها أطفال",
};
export const SORT_LABEL: Record<GridSort, string> = {
  no: "الفترة ثم الغرفة",
  date: "تاريخ الدخول",
  name: "الاسم",
  type: "نوع الغرفة",
  price: "السعر",
};

const DIACRITICS = /[ً-ٰٟـ]/g;
/** Arabic-friendly search text: no tashkeel / tatweel, alef and ya forms folded, Arabic digits as 0-9. */
export const fold = (s: string): string =>
  s
    .toLocaleLowerCase()
    .replace(DIACRITICS, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .trim();

const MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "ابريل",
  "مايو",
  "يونيو",
  "يوليو",
  "اغسطس",
  "سبتمبر",
  "اكتوبر",
  "نوفمبر",
  "ديسمبر",
];
/** A date as people type it: 2026-11-25, 25/11/2026, 25/11, 25-11, «25 نوفمبر». */
export function dateWords(iso: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return "";
  const [y, mo, d] = [m[1]!, m[2]!, m[3]!];
  const day = String(Number(d));
  const mon = String(Number(mo));
  return `${iso} ${d}/${mo}/${y} ${day}/${mon}/${y} ${d}/${mo} ${day}/${mon} ${d}-${mo} ${day} ${MONTHS[Number(mo) - 1] ?? ""}`;
}

export function matches(i: GridItem, v: GridView): boolean {
  if (v.filter === "unnamed" && i.name.trim() !== "") return false;
  if (v.filter === "named" && i.name.trim() === "") return false;
  if (v.filter === "kids" && i.kids <= 0) return false;
  const q = fold(v.q);
  if (!q) return true;
  const hay = fold(
    `${i.type} ${i.also ?? ""} ${i.name} ${i.phone} غرفة ${i.room ?? i.no} ${i.room ?? i.no} فترة ${i.period ?? 1} ${dateWords(i.checkIn)} ${dateWords(i.checkOut)}`,
  );
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** The rows to show, in the order picked (ties keep the room number order). */
export function viewRows<T extends GridItem>(rows: readonly T[], v: GridView): T[] {
  const out = rows.filter((r) => matches(r, v));
  const dir = v.desc ? -1 : 1;
  const text = (a: string, b: string) => {
    // empty values go last whichever way it is sorted
    if (!a.trim() && !b.trim()) return 0;
    if (!a.trim()) return 1;
    if (!b.trim()) return -1;
    return dir * a.localeCompare(b, "ar");
  };
  return out.sort((a, b) => {
    let c = 0;
    if (v.sort === "name") c = text(a.name, b.name);
    else if (v.sort === "date") c = dir * (a.checkIn ?? "").localeCompare(b.checkIn ?? "");
    else if (v.sort === "type") c = text(a.type, b.type);
    else if (v.sort === "price") {
      if (a.total === null && b.total === null) c = 0;
      else if (a.total === null) c = 1;
      else if (b.total === null) c = -1;
      else c = dir * (a.total - b.total);
    } else c = dir * (a.no - b.no);
    return c !== 0 ? c : a.no - b.no;
  });
}

export function gridCounts(rows: readonly GridItem[]): Record<GridFilter, number> {
  return {
    all: rows.length,
    unnamed: rows.filter((r) => r.name.trim() === "").length,
    named: rows.filter((r) => r.name.trim() !== "").length,
    kids: rows.filter((r) => r.kids > 0).length,
  };
}

/** per-night price of a room total over `nights` (null when unknown) */
export const perNight = (total: number | null, nights: number): number | null =>
  total === null || !(nights > 0) ? null : Math.round((total / nights) * 100) / 100;
